import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Crown,
  ExternalLink,
  ImagePlus,
  Loader2,
  ScanLine,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { apiFetchJson } from '../lib/apiClient';
import { resolveVisiblePlans } from '../lib/plans';
import { MEDICATION_CATEGORIES } from '../lib/referenceData';
import { compressImageToDataUrl, MAX_MEDICATION_PHOTO_DATA_URL_CHARS } from '../lib/storage';
import {
  hasFullGeminiSubscription,
  hasProAiSubscription,
  type FindMedicationPhotoResponse,
  type MedicationPhotoCandidate,
  type SmartProductAssistResponse,
  type SmartProductSuggestion,
} from '../shared/apiContracts';
import { TAX_CATEGORY_LABELS } from '../lib/countryEngine';
import type { Medication, MedicationCategory, Pharmacy, SubscriptionPlan, TaxCategory } from '../types';

interface MedicationModalProps {
  open: boolean;
  onClose: () => void;
  editing: Medication | null;
  pharmacy?: Pharmacy | null;
  isAdmin?: boolean;
  catalogMedications?: Medication[];
  subscriptionPlans?: SubscriptionPlan[];
  initialAiMode?: boolean;
  onRequestUpgrade?: () => void;
  onSave: (data: {
    id?: string;
    name: string;
    genericName: string;
    category: MedicationCategory;
    dosage: string;
    form: string;
    priceXof: number;
    stockQty: number;
    lowStockThreshold: number;
    batchNumber: string;
    barcode: string;
    photoDataUrl?: string;
    expiryDate: string;
    requiresPrescription: boolean;
    blockedExpired: boolean;
    taxExempt: boolean;
    taxCategory: TaxCategory;
    description: string;
  }) => Promise<void>;
}

type AssistTab = 'manual' | 'ai';

interface CompressedImage {
  base64: string;
  mimeType: 'image/jpeg';
  previewUrl: string;
}

async function compressImageForAi(file: File): Promise<CompressedImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Impossible de lire cette image.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error('Format d’image non reconnu.'));
      img.onload = () => {
        const maxSide = 1200;
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        if (width > maxSide || height > maxSide) {
          const ratio = Math.min(maxSide / width, maxSide / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Traitement image indisponible sur cet appareil.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressedUrl = canvas.toDataURL('image/jpeg', 0.82);
        const base64 = compressedUrl.split(',')[1] || '';
        resolve({
          base64,
          mimeType: 'image/jpeg',
          previewUrl: compressedUrl,
        });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

async function tryDetectBarcode(file: File): Promise<string> {
  try {
    const win = window as unknown as {
      BarcodeDetector?: new (opts: { formats: string[] }) => {
        detect: (source: ImageBitmapSource) => Promise<{ rawValue?: string }[]>;
      };
    };
    if (!win.BarcodeDetector || typeof createImageBitmap !== 'function') return '';
    const detector = new win.BarcodeDetector({
      formats: ['ean_13', 'ean_8', 'code_128', 'qr_code', 'upc_a', 'upc_e'],
    });
    const bitmap = await createImageBitmap(file);
    try {
      const hits = await detector.detect(bitmap);
      return hits[0]?.rawValue?.trim() || '';
    } finally {
      bitmap.close?.();
    }
  } catch {
    return '';
  }
}

export function MedicationModal({
  open,
  onClose,
  editing,
  pharmacy,
  isAdmin = false,
  catalogMedications = [],
  subscriptionPlans = [],
  initialAiMode = false,
  onRequestUpgrade,
  onSave,
}: MedicationModalProps) {
  const [assistTab, setAssistTab] = useState<AssistTab>('manual');
  const [name, setName] = useState('');
  const [genericName, setGenericName] = useState('');
  const [category, setCategory] = useState<MedicationCategory>('Antibiotiques');
  const [dosage, setDosage] = useState('');
  const [form, setForm] = useState('Boîte de 12 comprimés');
  const [priceXof, setPriceXof] = useState('2500');
  const [stockQty, setStockQty] = useState('30');
  const [lowStockThreshold, setLowStockThreshold] = useState('10');
  const [batchNumber, setBatchNumber] = useState('');
  const [barcode, setBarcode] = useState('');
  const [expiryDate, setExpiryDate] = useState('2028-06-30');
  const [requiresPrescription, setRequiresPrescription] = useState(false);
  const [blockedExpired, setBlockedExpired] = useState(false);
  const [taxExempt, setTaxExempt] = useState(false);
  const [taxCategory, setTaxCategory] = useState<TaxCategory>('standard');
  const [description, setDescription] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(undefined);
  const [photoPreparing, setPhotoPreparing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Catalog autocomplete state
  const [showSuggestions, setShowSuggestions] = useState(false);

  // Gemini Pro AI state
  const [aiQuery, setAiQuery] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSuggestion, setAiSuggestion] = useState<SmartProductSuggestion | null>(null);
  const [aiAlternatives, setAiAlternatives] = useState<SmartProductSuggestion[]>([]);
  const [scannedPreview, setScannedPreview] = useState<string | null>(null);
  const [scannedFile, setScannedFile] = useState<File | null>(null);
  const [detectedBarcodeHint, setDetectedBarcodeHint] = useState<string | null>(null);
  const [appliedNotice, setAppliedNotice] = useState<string | null>(null);

  // Real photo lookup state (Gemini Google Search grounding)
  const [photoSearching, setPhotoSearching] = useState(false);
  const [photoSearchError, setPhotoSearchError] = useState<string | null>(null);
  const [photoSearchNote, setPhotoSearchNote] = useState<string | null>(null);
  const [photoCandidates, setPhotoCandidates] = useState<MedicationPhotoCandidate[]>([]);
  const [photoSources, setPhotoSources] = useState<Array<{ url: string; title?: string }>>([]);
  const [brokenPhotoUrls, setBrokenPhotoUrls] = useState<string[]>([]);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const productPhotoCameraRef = useRef<HTMLInputElement | null>(null);
  const productPhotoGalleryRef = useRef<HTMLInputElement | null>(null);

  const hasProAi = useMemo(() => {
    if (isAdmin) return true;
    return hasProAiSubscription(pharmacy?.plan);
  }, [isAdmin, pharmacy?.plan]);

  const hasFullGemini = useMemo(() => {
    if (isAdmin) return true;
    return hasFullGeminiSubscription(pharmacy?.plan);
  }, [isAdmin, pharmacy?.plan]);

  const { proPlanPrice, maxPlanPrice } = useMemo(() => {
    const visible = resolveVisiblePlans(subscriptionPlans);
    const pro = visible.find((p) => p.id.toLowerCase() === 'pro');
    const max = visible.find((p) => p.id.toLowerCase() === 'gemini-max');
    return {
      proPlanPrice: pro ? `${Math.round(pro.monthlyPriceXof).toLocaleString('fr-FR')} FCFA/mois` : '39 000 FCFA/mois',
      maxPlanPrice: max ? `${Math.round(max.monthlyPriceXof).toLocaleString('fr-FR')} FCFA/mois` : '59 000 FCFA/mois',
    };
  }, [subscriptionPlans]);

  // Unique known products across NokaPharma catalog for instant autocomplete
  const uniqueCatalog = useMemo(() => {
    const seen = new Set<string>();
    const list: Medication[] = [];
    for (const m of catalogMedications) {
      const key = `${m.name.toLowerCase()}|${m.dosage.toLowerCase()}|${m.form.toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        list.push(m);
      }
    }
    return list;
  }, [catalogMedications]);

  const catalogMatches = useMemo(() => {
    const term = (assistTab === 'ai' ? aiQuery : name).trim().toLowerCase();
    if (term.length < 2) return uniqueCatalog.slice(0, 5);
    return uniqueCatalog
      .filter(
        (m) =>
          m.name.toLowerCase().includes(term) ||
          m.genericName.toLowerCase().includes(term) ||
          (m.barcode || '').toLowerCase().includes(term)
      )
      .slice(0, 6);
  }, [uniqueCatalog, assistTab, aiQuery, name]);

  useEffect(() => {
    if (editing) {
      setName(editing.name);
      setGenericName(editing.genericName);
      setCategory(editing.category);
      setDosage(editing.dosage);
      setForm(editing.form);
      setPriceXof(String(editing.priceXof));
      setStockQty(String(editing.stockQty));
      setLowStockThreshold(String(editing.lowStockThreshold));
      setBatchNumber(editing.batchNumber);
      setBarcode(editing.barcode || '');
      setExpiryDate(editing.expiryDate);
      setRequiresPrescription(editing.requiresPrescription);
      setBlockedExpired(Boolean(editing.blockedExpired));
      setTaxExempt(Boolean(editing.taxExempt));
      setTaxCategory(editing.taxCategory || (editing.taxExempt ? 'exempt' : 'standard'));
      setDescription(editing.description || '');
      setPhotoDataUrl(editing.photoDataUrl);
      setAssistTab('manual');
    } else {
      setName('');
      setGenericName('');
      setCategory('Antibiotiques');
      setDosage('');
      setForm('Boîte de 12 comprimés');
      setPriceXof('2500');
      setStockQty('30');
      setLowStockThreshold('10');
      setBatchNumber(`LOT-${new Date().getFullYear().toString().slice(-2)}${Math.floor(10 + Math.random() * 89)}`);
      setBarcode(`34009${Math.floor(10000000 + Math.random() * 89999999)}`);
      setExpiryDate('2028-06-30');
      setRequiresPrescription(false);
      setBlockedExpired(false);
      setDescription('');
      setPhotoDataUrl(undefined);
      setAssistTab(initialAiMode ? 'ai' : 'manual');
    }
    setErrorMsg(null);
    setAiQuery('');
    setAiError(null);
    setAiSuggestion(null);
    setAiAlternatives([]);
    setScannedPreview(null);
    setScannedFile(null);
    setDetectedBarcodeHint(null);
    setAppliedNotice(null);
    setShowSuggestions(false);
    setPhotoSearching(false);
    setPhotoSearchError(null);
    setPhotoSearchNote(null);
    setPhotoCandidates([]);
    setPhotoSources([]);
    setBrokenPhotoUrls([]);
  }, [editing, open, initialAiMode]);

  if (!open) return null;

  const applyCatalogProduct = (med: Medication) => {
    setName(med.name);
    setGenericName(med.genericName);
    setCategory(med.category);
    setDosage(med.dosage);
    setForm(med.form);
    setRequiresPrescription(med.requiresPrescription);
    if (med.description) setDescription(med.description);
    if (med.barcode) setBarcode(med.barcode);
    if (med.photoDataUrl && !photoDataUrl) setPhotoDataUrl(med.photoDataUrl);
    if (med.priceXof >= 50) setPriceXof(String(med.priceXof));
    setShowSuggestions(false);
    setAppliedNotice(`Fiche « ${med.name} » reprise depuis le catalogue NokaPharma.`);
  };

  const applyAiSuggestion = (item: SmartProductSuggestion, label = 'Suggestion IA Gemini') => {
    setName(item.name);
    setGenericName(item.genericName);
    setCategory(item.category as MedicationCategory);
    setDosage(item.dosage);
    setForm(item.form);
    setRequiresPrescription(item.requiresPrescription);
    if (item.description) setDescription(item.description);
    if (item.barcode) setBarcode(item.barcode);
    if (item.suggestedPriceXof && item.suggestedPriceXof >= 50) {
      setPriceXof(String(item.suggestedPriceXof));
    }
    setAppliedNotice(`${label} appliquée — vérifiez le prix, le lot et la date de péremption.`);
  };

  const findRealPhotosWithGemini = async (override?: {
    name?: string;
    genericName?: string;
    dosage?: string;
    form?: string;
    barcode?: string;
    autoSelectFirst?: boolean;
  }) => {
    if (!pharmacy?.id) {
      setPhotoSearchError('Créez ou sélectionnez d’abord une officine.');
      return;
    }
    const targetName = (override?.name || name || aiQuery).trim();
    if (targetName.length < 2) {
      setPhotoSearchError('Saisissez d’abord le nom du médicament (ex. Doliprane 1000 mg).');
      return;
    }
    setPhotoSearching(true);
    setPhotoSearchError(null);
    setPhotoSearchNote(null);
    setBrokenPhotoUrls([]);
    try {
      const res = await apiFetchJson<FindMedicationPhotoResponse>('/api/pharmacy/ai-find-photo', {
        method: 'POST',
        auth: 'required',
        body: {
          pharmacyId: pharmacy.id,
          name: targetName,
          genericName: override?.genericName ?? genericName,
          dosage: override?.dosage ?? dosage,
          form: override?.form ?? form,
          barcode: override?.barcode ?? barcode,
        },
      });
      const list = Array.isArray(res.images) ? res.images : [];
      setPhotoCandidates(list);
      setPhotoSources(Array.isArray(res.sources) ? res.sources : []);
      if (list.length > 0 && (override?.autoSelectFirst !== false)) {
        setPhotoDataUrl(list[0].url);
        setPhotoSearchNote(
          `${list.length} vraie(s) photo(s) trouvée(s) — la première a été ajoutée automatiquement.`
        );
      } else {
        setPhotoSearchNote(
          res.message || 'Aucune photo publique vérifiée trouvée pour ce produit.'
        );
      }
    } catch (err) {
      setPhotoSearchError(
        err instanceof Error
          ? err.message
          : 'Impossible de rechercher des photos réelles pour le moment.'
      );
    } finally {
      setPhotoSearching(false);
    }
  };

  const runGeminiAssist = async (opts?: {
    overrideQuery?: string;
    overrideBarcode?: string;
    image?: CompressedImage;
  }) => {
    if (!pharmacy?.id) {
      setAiError('Créez ou sélectionnez d’abord une officine pour utiliser l’ajout IA.');
      return;
    }
    const queryText = (opts?.overrideQuery ?? aiQuery).trim();
    const barcodeText = (opts?.overrideBarcode ?? detectedBarcodeHint ?? '').trim();
    const image = opts?.image;

    if (!queryText && !barcodeText && !image) {
      setAiError('Saisissez un nom de produit ou scannez une photo de la boîte.');
      return;
    }

    setAiLoading(true);
    setAiError(null);
    setAppliedNotice(null);

    try {
      const res = await apiFetchJson<SmartProductAssistResponse>('/api/pharmacy/ai-product-assist', {
        method: 'POST',
        auth: 'required',
        body: {
          pharmacyId: pharmacy.id,
          ...(queryText ? { query: queryText } : {}),
          ...(barcodeText ? { barcode: barcodeText } : {}),
          ...(image ? { imageBase64: image.base64, imageMimeType: image.mimeType } : {}),
        },
      });
      setAiSuggestion(res.suggestion);
      setAiAlternatives(res.alternatives || []);
      applyAiSuggestion(res.suggestion, 'Fiche générée par IA Gemini');
      // If user didn't scan their own photo and has no photo yet, automatically fetch real box photos via Gemini
      if (!image && !photoDataUrl) {
        findRealPhotosWithGemini({
          name: res.suggestion.name,
          genericName: res.suggestion.genericName,
          dosage: res.suggestion.dosage,
          form: res.suggestion.form,
          barcode: res.suggestion.barcode || barcodeText,
          autoSelectFirst: true,
        }).catch(() => {});
      }
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'Impossible d’analyser ce produit avec Gemini pour le moment.'
      );
    } finally {
      setAiLoading(false);
    }
  };

  const handlePhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setAiError('Veuillez sélectionner une image (JPG, PNG ou WebP).');
      return;
    }

    setAiError(null);
    setAiLoading(true);
    setScannedFile(file);
    try {
      const [compressed, scannedCode] = await Promise.all([
        compressImageForAi(file),
        tryDetectBarcode(file),
      ]);
      setScannedPreview(compressed.previewUrl);
      // Automatically keep a compressed product photo so patients see the real box!
      compressImageToDataUrl(file, {
        maxSide: 560,
        maxChars: MAX_MEDICATION_PHOTO_DATA_URL_CHARS,
        initialQuality: 0.72,
      })
        .then((thumb) => setPhotoDataUrl(thumb.dataUrl))
        .catch(() => {});
      if (scannedCode) {
        setDetectedBarcodeHint(scannedCode);
        setBarcode(scannedCode);
      }
      await runGeminiAssist({
        image: compressed,
        overrideBarcode: scannedCode || undefined,
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Erreur lors de la lecture de la photo.');
      setAiLoading(false);
    }
  };

  const handleProductPhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Veuillez sélectionner une image (JPG, PNG ou WebP).');
      return;
    }
    setErrorMsg(null);
    setPhotoPreparing(true);
    try {
      const thumb = await compressImageToDataUrl(file, {
        maxSide: 560,
        maxChars: MAX_MEDICATION_PHOTO_DATA_URL_CHARS,
        initialQuality: 0.72,
      });
      setPhotoDataUrl(thumb.dataUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de préparer la photo produit.');
    } finally {
      setPhotoPreparing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsedPrice = Number(priceXof);
    const parsedStock = Number(stockQty);
    const parsedThreshold = Number(lowStockThreshold);

    if (name.trim().length < 2 || genericName.trim().length < 2) {
      setErrorMsg('Veuillez renseigner le nom commercial et la DCI générique.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 50) {
      setErrorMsg('Le prix unitaire doit être supérieur ou égal à 50 FCFA.');
      return;
    }
    if (!Number.isFinite(parsedStock) || parsedStock < 0) {
      setErrorMsg('La quantité en stock ne peut pas être négative.');
      return;
    }

    setSaving(true);
    try {
      await onSave({
        id: editing?.id,
        name: name.trim(),
        genericName: genericName.trim(),
        category,
        dosage: dosage.trim() || 'Standard',
        form: form.trim() || 'Boîte',
        priceXof: Math.round(parsedPrice),
        stockQty: Math.round(parsedStock),
        lowStockThreshold: Math.max(0, Math.round(parsedThreshold || 0)),
        batchNumber: batchNumber.trim() || 'LOT-2601',
        barcode: barcode.trim(),
        photoDataUrl,
        expiryDate: expiryDate || '2028-06-30',
        requiresPrescription,
        blockedExpired,
        taxExempt: taxExempt || taxCategory === 'exempt',
        taxCategory: taxExempt ? 'exempt' : taxCategory,
        description: description.trim(),
      });
      onClose();
    } catch {
      setErrorMsg('Impossible d’enregistrer cette fiche pour le moment.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full rounded-xl border border-[#DCE5E1] bg-[#F8FAF9] px-3 py-2 text-sm text-[#0E2421] outline-none focus:border-[#052E2B] dark:border-[#21403C] dark:bg-[#091514] dark:text-[#ECF4F2]';

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <div className="fixed inset-0 bg-black/50 backdrop-blur-xs" onClick={onClose} />
      <div className="relative z-10 flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[28px] border border-[#DCE5E1] bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl sm:rounded-3xl sm:pb-0 dark:border-[#1E3B37] dark:bg-[#0D1E1C]">
        <div className="flex justify-center pt-2.5 sm:hidden">
          <span className="h-1 w-10 rounded-full bg-[#CBD7D3] dark:bg-[#2A4A45]" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[#E3EAE6] px-4 py-3.5 sm:px-6 sm:py-4 dark:border-[#1E3B37]">
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold text-[#0E2421] sm:text-lg dark:text-[#ECF4F2]">
              {editing ? 'Modifier le médicament / lot' : 'Ajouter un produit au stock'}
            </h2>
            <p className="text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
              Recherche marque instantanée ou scan intelligent IA Gemini
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#5E7470] hover:bg-[#F2F6F4] dark:hover:bg-[#17312E]"
            aria-label="Fermer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode switch */}
        {!editing && (
          <div className="flex gap-2 border-b border-[#E3EAE6] bg-[#F8FAF9] px-4 py-2.5 sm:px-6 dark:border-[#1E3B37] dark:bg-[#091514]">
            <button
              type="button"
              onClick={() => setAssistTab('ai')}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-bold transition ${
                assistTab === 'ai'
                  ? 'bg-[#052E2B] text-[#D9F976] shadow-xs'
                  : 'bg-white text-[#4C6460] hover:bg-[#EEF4F2] dark:bg-[#0D1E1C] dark:text-[#A4C0BA]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Ajout intelligent IA
              <span className="rounded-full bg-[#D9F976] px-1.5 py-0.5 text-[9px] font-extrabold text-[#052E2B]">
                {hasFullGemini ? 'MAX' : 'PRO'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setAssistTab('manual')}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-bold transition ${
                assistTab === 'manual'
                  ? 'bg-[#052E2B] text-[#D9F976] shadow-xs'
                  : 'bg-white text-[#4C6460] hover:bg-[#EEF4F2] dark:bg-[#0D1E1C] dark:text-[#A4C0BA]'
              }`}
            >
              <Search className="h-3.5 w-3.5" />
              Catalogue &amp; saisie
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto p-4 sm:p-6">
          {/* Pro IA Gemini Panel */}
          {!editing && assistTab === 'ai' && (
            <div className="rounded-2xl border border-[#0D5C46]/25 bg-[#052E2B] p-4 text-white">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#D9F976] text-[#052E2B]">
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-xs font-bold text-white">
                      Assistant Produit IA Gemini
                    </p>
                    <p className="text-[11px] text-white/65">
                      Trouvez une marque ou scannez directement la boîte
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-bold text-[#D9F976]">
                  <Crown className="h-3 w-3" />
                  {hasFullGemini
                    ? 'Gemini IA Max actif'
                    : hasProAi
                    ? 'Avantage Pro actif'
                    : 'Pro / Gemini IA Max'}
                </span>
              </div>

              {hasProAi ? (
                <>
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/50" />
                      <input
                        type="text"
                        value={aiQuery}
                        onChange={(e) => setAiQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            runGeminiAssist();
                          }
                        }}
                        placeholder="Ex. Doliprane 1000, Coartem, Augmentin 1g…"
                        className="w-full rounded-full border border-white/20 bg-white/10 py-2 pl-9 pr-3 text-xs text-white placeholder:text-white/50 outline-none focus:border-[#D9F976]"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={() => runGeminiAssist()}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#D9F976] px-4 py-2 text-xs font-bold text-[#052E2B] transition hover:bg-[#CCF25A] disabled:opacity-60"
                    >
                      {aiLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Wand2 className="h-3.5 w-3.5" />
                      )}
                      {aiLoading ? 'Analyse…' : 'Compléter avec IA'}
                    </button>
                  </div>

                  {/* Camera / Photo scan inputs */}
                  <input
                    ref={cameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handlePhotoSelected}
                    className="hidden"
                  />
                  <input
                    ref={galleryInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoSelected}
                    className="hidden"
                  />

                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={() => cameraInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-white/20 disabled:opacity-50"
                    >
                      <Camera className="h-3.5 w-3.5 text-[#D9F976]" />
                      Scanner le nom / boîte
                    </button>
                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={() => galleryInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-white/20 disabled:opacity-50"
                    >
                      <ImagePlus className="h-3.5 w-3.5 text-[#D9F976]" />
                      Importer une photo
                    </button>
                    {detectedBarcodeHint && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-1 font-mono text-[10px] font-semibold text-emerald-200">
                        <ScanLine className="h-3 w-3" />
                        EAN : {detectedBarcodeHint}
                      </span>
                    )}
                  </div>

                  {scannedPreview && (
                    <div className="mt-3 flex items-center gap-3 rounded-xl bg-white/10 p-2">
                      <img
                        src={scannedPreview}
                        alt="Boîte scannée"
                        className="h-12 w-12 rounded-lg object-cover"
                      />
                      <div className="min-w-0 flex-1 text-[11px]">
                        <p className="font-semibold text-white">Photo analysée par Gemini</p>
                        <p className="truncate text-white/65">
                          Les infos et la photo réelle de la boîte ont été ajoutées ci-dessous.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setScannedPreview(null);
                          setScannedFile(null);
                          setDetectedBarcodeHint(null);
                        }}
                        className="rounded-full p-1 text-white/60 hover:bg-white/10 hover:text-white"
                        aria-label="Retirer la photo"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Quick matches from NokaPharma catalog */}
                  {catalogMatches.length > 0 && !aiSuggestion && (
                    <div className="mt-3 border-t border-white/10 pt-2.5">
                      <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-white/55">
                        Déjà sur NokaPharma (1 clic, gratuit)
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {catalogMatches.slice(0, 4).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => applyCatalogProduct(m)}
                            className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[#D9F976] hover:text-[#052E2B]"
                          >
                            {m.name} {m.dosage}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* AI Error */}
                  {aiError && (
                    <p className="mt-3 rounded-xl bg-rose-500/20 px-3 py-2 text-[11px] font-semibold text-rose-100">
                      {aiError}
                    </p>
                  )}

                  {/* AI Result & Alternative dosages */}
                  {aiSuggestion && (
                    <div className="mt-3 space-y-2 rounded-xl border border-[#D9F976]/30 bg-white/10 p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-[#D9F976]">
                            {aiSuggestion.name} — {aiSuggestion.dosage}
                          </p>
                          <p className="text-[11px] text-white/80">
                            {aiSuggestion.genericName} · {aiSuggestion.form} · {aiSuggestion.category}
                          </p>
                        </div>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            aiSuggestion.requiresPrescription
                              ? 'bg-amber-400/25 text-amber-100'
                              : 'bg-emerald-400/25 text-emerald-100'
                          }`}
                        >
                          {aiSuggestion.requiresPrescription ? 'Ordonnance' : 'Vente libre'}
                        </span>
                      </div>

                      {aiSuggestion.confidenceNote && (
                        <p className="text-[10px] leading-relaxed text-white/70">
                          Vérification pharmacien : {aiSuggestion.confidenceNote}
                        </p>
                      )}

                      {aiAlternatives.length > 0 && (
                        <div className="pt-1">
                          <p className="mb-1 text-[10px] font-semibold text-white/60">
                            Autres présentations détectées :
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {aiAlternatives.map((alt, idx) => (
                              <button
                                key={`${alt.name}-${alt.dosage}-${idx}`}
                                type="button"
                                onClick={() => applyAiSuggestion(alt, 'Variante IA appliquée')}
                                className="rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-[10px] font-semibold text-white transition hover:border-[#D9F976] hover:text-[#D9F976]"
                              >
                                {alt.name} · {alt.dosage}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="mt-3 rounded-xl border border-[#D9F976]/30 bg-white/8 p-3.5 text-xs">
                  <p className="font-bold text-[#D9F976]">
                    Gagnez du temps avec l’Avantage Pro — IA Gemini
                  </p>
                  <ul className="mt-2 space-y-1 text-[11px] text-white/80">
                    <li>• Identification automatique du nom commercial, de la DCI et de la catégorie</li>
                    <li>• Scan photo d’une boîte pour pré-remplir la fiche produit en quelques secondes</li>
                    <li>• Suggestions de dosages, conditionnements et statut d’ordonnance</li>
                  </ul>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-white/90">
                      Pro : {proPlanPrice} · Gemini IA Max : {maxPlanPrice}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onRequestUpgrade?.();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#D9F976] px-4 py-1.5 text-xs font-bold text-[#052E2B] hover:bg-[#CCF25A]"
                    >
                      <Crown className="h-3.5 w-3.5" />
                      Passer en Pro IA
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {appliedNotice && (
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{appliedNotice}</span>
            </div>
          )}

          {/* Real product photo uploader + Gemini web photo search */}
          <div className="space-y-3 rounded-2xl border border-[#DCE5E1] bg-[#F8FAF9] p-3 dark:border-[#21403C] dark:bg-[#091514]">
            <div className="flex flex-wrap items-center gap-3">
              <input
                ref={productPhotoCameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleProductPhotoSelected}
                className="hidden"
              />
              <input
                ref={productPhotoGalleryRef}
                type="file"
                accept="image/*"
                onChange={handleProductPhotoSelected}
                className="hidden"
              />
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#DCE5E1] bg-white dark:border-[#21403C] dark:bg-[#0D1E1C]">
                {photoDataUrl ? (
                  <img
                    src={photoDataUrl}
                    alt={name || 'Photo du produit'}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                    onError={() => {
                      const next = brokenPhotoUrls.includes(photoDataUrl)
                        ? brokenPhotoUrls
                        : [...brokenPhotoUrls, photoDataUrl];
                      setBrokenPhotoUrls(next);
                      const fallback = photoCandidates.find((c) => !next.includes(c.url));
                      if (fallback) {
                        setPhotoDataUrl(fallback.url);
                      } else if (photoCandidates.some((c) => c.url === photoDataUrl)) {
                        setPhotoDataUrl(undefined);
                      }
                    }}
                  />
                ) : (
                  <ImagePlus className="h-6 w-6 text-[#8AA09B]" />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div>
                  <p className="text-xs font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                    Photo réelle du produit (visible par les clients)
                  </p>
                  <p className="text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
                    {photoSearching
                      ? 'Gemini recherche des vraies photos de la boîte sur le web…'
                      : photoPreparing
                      ? 'Optimisation de la photo…'
                      : photoDataUrl
                      ? 'Photo enregistrée avec le médicament.'
                      : 'Prenez la boîte en photo ou laissez Gemini trouver la vraie photo.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={photoSearching || photoPreparing}
                    onClick={() => {
                      if (!hasProAi) {
                        onRequestUpgrade?.();
                        return;
                      }
                      findRealPhotosWithGemini({ autoSelectFirst: true });
                    }}
                    className="inline-flex items-center gap-1 rounded-full bg-[#D9F976] px-3 py-1 text-[11px] font-bold text-[#052E2B] transition hover:bg-[#CCF25A] disabled:opacity-50"
                  >
                    {photoSearching ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Sparkles className="h-3 w-3" />
                    )}
                    {photoSearching ? 'Recherche…' : 'Trouver photo (Gemini)'}
                  </button>
                  <button
                    type="button"
                    disabled={photoPreparing}
                    onClick={() => productPhotoCameraRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-full bg-[#052E2B] px-3 py-1 text-[11px] font-bold text-[#D9F976] disabled:opacity-50"
                  >
                    <Camera className="h-3 w-3" />
                    Prendre photo
                  </button>
                  <button
                    type="button"
                    disabled={photoPreparing}
                    onClick={() => productPhotoGalleryRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-full border border-[#DCE5E1] bg-white px-3 py-1 text-[11px] font-semibold text-[#0E2421] dark:border-[#21403C] dark:bg-[#0D1E1C] dark:text-[#ECF4F2]"
                  >
                    <ImagePlus className="h-3 w-3" />
                    Galerie
                  </button>
                  {scannedFile && !photoDataUrl && (
                    <button
                      type="button"
                      disabled={photoPreparing}
                      onClick={() => {
                        setPhotoPreparing(true);
                        compressImageToDataUrl(scannedFile, {
                          maxSide: 560,
                          maxChars: MAX_MEDICATION_PHOTO_DATA_URL_CHARS,
                          initialQuality: 0.72,
                        })
                          .then((t) => setPhotoDataUrl(t.dataUrl))
                          .catch(() => {})
                          .finally(() => setPhotoPreparing(false));
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-[#EAF5DE] px-3 py-1 text-[11px] font-semibold text-[#052E2B]"
                    >
                      Réutiliser le scan
                    </button>
                  )}
                  {photoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setPhotoDataUrl(undefined)}
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 className="h-3 w-3" />
                      Retirer
                    </button>
                  )}
                </div>
              </div>
            </div>

            {photoSearchError && (
              <p className="rounded-xl bg-rose-50 px-3 py-2 text-[11px] font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-200">
                {photoSearchError}
              </p>
            )}

            {photoSearchNote && !photoSearchError && (
              <p className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                {photoSearchNote}
              </p>
            )}

            {photoCandidates.filter((c) => !brokenPhotoUrls.includes(c.url)).length > 0 && (
              <div className="space-y-1.5 border-t border-[#E3EAE6] pt-2.5 dark:border-[#1E3B37]">
                <p className="text-[10.5px] font-semibold text-[#5E7470] dark:text-[#8FB0AA]">
                  Sélectionnez la photo exacte de la boîte :
                </p>
                <div className="flex flex-wrap gap-2">
                  {photoCandidates
                    .filter((c) => !brokenPhotoUrls.includes(c.url))
                    .map((cand) => {
                      const selected = photoDataUrl === cand.url;
                      return (
                        <button
                          key={cand.url}
                          type="button"
                          onClick={() => {
                            setPhotoDataUrl(cand.url);
                            setPhotoSearchNote(
                              `Photo sélectionnée${cand.host ? ` (${cand.host})` : ''}. Vérifiez qu’elle correspond au bon dosage.`
                            );
                          }}
                          className={`group relative flex flex-col items-center overflow-hidden rounded-xl border-2 bg-white p-1 transition dark:bg-[#0D1E1C] ${
                            selected
                              ? 'border-[#052E2B] ring-2 ring-[#D9F976] dark:border-[#D9F976]'
                              : 'border-[#DCE5E1] hover:border-[#052E2B]/50 dark:border-[#21403C]'
                          }`}
                        >
                          <img
                            src={cand.url}
                            alt={cand.title || name || 'Photo médicament'}
                            referrerPolicy="no-referrer"
                            className="h-14 w-14 rounded-lg object-contain"
                            onError={() => {
                              setBrokenPhotoUrls((prev) =>
                                prev.includes(cand.url) ? prev : [...prev, cand.url]
                              );
                            }}
                          />
                          {cand.host && (
                            <span className="mt-0.5 max-w-[60px] truncate text-[9px] font-medium text-[#5E7470]">
                              {cand.host}
                            </span>
                          )}
                          {selected && (
                            <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#052E2B] text-[#D9F976]">
                              <CheckCircle2 className="h-3 w-3" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            {photoSources.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px] text-[#5E7470]">
                <span className="font-semibold">Sources :</span>
                {photoSources.slice(0, 4).map((src) => {
                  let label = src.title || src.url;
                  try {
                    label = new URL(src.url).hostname.replace(/^www\./, '');
                  } catch {
                    // keep fallback label
                  }
                  return (
                    <a
                      key={src.url}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 rounded-full bg-white px-2 py-0.5 font-medium text-[#052E2B] underline-offset-2 hover:underline dark:bg-[#0D1E1C] dark:text-[#D9F976]"
                    >
                      {label}
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="relative">
              <label className="mb-1 block text-xs font-semibold">Nom commercial / Marque *</label>
              <input
                type="text"
                value={name}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
                onChange={(e) => {
                  setName(e.target.value);
                  setShowSuggestions(true);
                }}
                placeholder="Ex. Doliprane, Coartem, Augmentin"
                className={inputClass}
                required
              />
              {!editing && showSuggestions && catalogMatches.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-48 overflow-y-auto rounded-2xl border border-[#DCE5E1] bg-white p-1.5 shadow-xl dark:border-[#21403C] dark:bg-[#0D1E1C]">
                  <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-[#6F8580]">
                    Produits trouvés sur NokaPharma
                  </p>
                  {catalogMatches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        applyCatalogProduct(m);
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs hover:bg-[#F2F6F4] dark:hover:bg-[#17312E]"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                          {m.name} {m.dosage}
                        </p>
                        <p className="truncate text-[11px] text-[#5E7470] dark:text-[#8FB0AA]">
                          {m.genericName} · {m.form}
                        </p>
                      </div>
                      <span className="ml-2 shrink-0 rounded-full bg-[#EEF6F4] px-2 py-0.5 text-[10px] font-semibold text-[#052E2B] dark:bg-[#17312E] dark:text-[#D9F976]">
                        Reprendre
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">DCI / Générique *</label>
              <input type="text" value={genericName} onChange={(e) => setGenericName(e.target.value)} className={inputClass} required />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold">Catégorie</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as MedicationCategory)}
                className={inputClass}
              >
                {MEDICATION_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Dosage</label>
              <input type="text" value={dosage} onChange={(e) => setDosage(e.target.value)} placeholder="Ex. 500 mg" className={inputClass} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Conditionnement</label>
              <input type="text" value={form} onChange={(e) => setForm(e.target.value)} className={inputClass} />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold">Prix (FCFA) *</label>
              <input type="number" min={50} value={priceXof} onChange={(e) => setPriceXof(e.target.value)} className={`${inputClass} font-mono`} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Stock actuel *</label>
              <input type="number" min={0} value={stockQty} onChange={(e) => setStockQty(e.target.value)} className={`${inputClass} font-mono`} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Seuil d’alerte</label>
              <input type="number" min={0} value={lowStockThreshold} onChange={(e) => setLowStockThreshold(e.target.value)} className={`${inputClass} font-mono`} />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold">Numéro de lot</label>
              <input type="text" value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} className={`${inputClass} font-mono`} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Code-barres</label>
              <input type="text" value={barcode} onChange={(e) => setBarcode(e.target.value)} className={`${inputClass} font-mono`} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Date péremption</label>
              <input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} className={`${inputClass} font-mono`} />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">Note posologie / conservation</label>
            <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className={`${inputClass} resize-none`} />
          </div>

          <div className="flex flex-col gap-2 text-xs font-medium">
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={requiresPrescription} onChange={(e) => setRequiresPrescription(e.target.checked)} className="accent-[#052E2B]" />
              Ordonnance médicale obligatoire
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-rose-700 dark:text-rose-300">
              <input type="checkbox" checked={blockedExpired} onChange={(e) => setBlockedExpired(e.target.checked)} className="accent-rose-600" />
              Bloquer ce lot à la vente (périmé / quarantaine)
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-3 text-xs sm:grid-cols-2 dark:border-[#1E3B37] dark:bg-[#091514]">
            <div>
              <label className="mb-1 block font-semibold">Catégorie fiscale</label>
              <select
                value={taxExempt ? 'exempt' : taxCategory}
                onChange={(e) => {
                  const val = e.target.value as TaxCategory;
                  setTaxCategory(val);
                  setTaxExempt(val === 'exempt');
                }}
                className={inputClass}
              >
                {(Object.keys(TAX_CATEGORY_LABELS) as TaxCategory[]).map((tc) => (
                  <option key={tc} value={tc}>
                    {TAX_CATEGORY_LABELS[tc]}
                  </option>
                ))}
              </select>
            </div>
            <label className="flex cursor-pointer items-center gap-2 self-end pb-2 font-semibold">
              <input
                type="checkbox"
                checked={taxExempt}
                onChange={(e) => {
                  setTaxExempt(e.target.checked);
                  if (e.target.checked) setTaxCategory('exempt');
                  else if (taxCategory === 'exempt') setTaxCategory('standard');
                }}
                className="accent-[#052E2B]"
              />
              Produit exonéré de taxe / TVA
            </label>
          </div>

          {errorMsg && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-[#E3EAE6] pt-3 dark:border-[#1E3B37]">
            <button type="button" onClick={onClose} className="rounded-full px-4 py-2 text-sm font-semibold text-[#5E7470]">
              Annuler
            </button>
            <button
              type="submit"
              disabled={saving || photoPreparing}
              className="rounded-full bg-[#D9F976] px-6 py-2 text-sm font-bold text-[#052E2B] hover:bg-[#CCF25A] disabled:opacity-60"
            >
              {photoPreparing
                ? 'Préparation photo…'
                : saving
                ? 'Enregistrement…'
                : editing
                ? 'Mettre à jour'
                : 'Enregistrer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
