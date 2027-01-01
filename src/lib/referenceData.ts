import heroPharmacyImg from '../assets/images/hero_pharmacy_1797690843219.jpg';
import deliveryCourierImg from '../assets/images/delivery_courier_1797690843229.jpg';
import mobilePaymentImg from '../assets/images/mobile_payment_1797690845103.jpg';
import pharmacyCareTeamImg from '../assets/images/pharmacy_care_team_1797690847085.jpg';
import prescriptionMobileImg from '../assets/images/prescription_mobile_1797690844067.jpg';
import pharmacistAvatarImg from '../assets/images/pharmacist_avatar_1797690845245.jpg';
import type { CityName, CountryConfig, MedicationCategory } from '../types';
import { DEFAULT_COUNTRIES_CONFIG } from './countryEngine';

export interface CityCoordInfo {
  lat: number;
  lng: number;
  tagline: string;
  landmarks: { name: string; x: number; y: number }[];
}

function cityEntry(lat: number, lng: number, tagline: string): CityCoordInfo {
  return {
    lat,
    lng,
    tagline,
    landmarks: [{ name: 'Centre-ville', x: 50, y: 50 }],
  };
}

export const CITY_COORDS: Record<CityName, CityCoordInfo> = {
  Dakar: {
    lat: 14.7167,
    lng: -17.4677,
    tagline: 'Plateau · Almadies · Mermoz',
    landmarks: [
      { name: 'Plateau', x: 52, y: 68 },
      { name: 'Almadies', x: 18, y: 34 },
      { name: 'Mermoz', x: 38, y: 48 },
      { name: 'Parcelles', x: 64, y: 26 },
    ],
  },
  Abidjan: {
    lat: 5.35995,
    lng: -4.00826,
    tagline: 'Cocody · Plateau · Marcory',
    landmarks: [
      { name: 'Cocody', x: 62, y: 35 },
      { name: 'Plateau', x: 46, y: 52 },
      { name: 'Marcory', x: 58, y: 74 },
      { name: 'Yopougon', x: 22, y: 44 },
    ],
  },
  Douala: {
    lat: 4.0511,
    lng: 9.7679,
    tagline: 'Bonanjo · Akwa · Bonapriso',
    landmarks: [
      { name: 'Bonanjo', x: 36, y: 58 },
      { name: 'Akwa', x: 50, y: 46 },
      { name: 'Bonapriso', x: 44, y: 72 },
      { name: 'Makepe', x: 72, y: 30 },
    ],
  },
  Cotonou: {
    lat: 6.3703,
    lng: 2.3912,
    tagline: 'Ganhi · Haie Vive · Cadjehoun',
    landmarks: [
      { name: 'Ganhi', x: 58, y: 56 },
      { name: 'Haie Vive', x: 34, y: 66 },
      { name: 'Cadjehoun', x: 28, y: 46 },
      { name: 'Akpakpa', x: 76, y: 44 },
    ],
  },
  Nairobi: {
    lat: -1.2921,
    lng: 36.8219,
    tagline: 'Westlands · Kilimani · CBD',
    landmarks: [
      { name: 'CBD', x: 52, y: 52 },
      { name: 'Westlands', x: 36, y: 30 },
      { name: 'Kilimani', x: 30, y: 62 },
      { name: 'Karen', x: 22, y: 80 },
    ],
  },
  Kinshasa: {
    lat: -4.3276,
    lng: 15.3136,
    tagline: 'Gombe · Lingwala · Limete',
    landmarks: [
      { name: 'Gombe', x: 44, y: 34 },
      { name: 'Lingwala', x: 50, y: 52 },
      { name: 'Limete', x: 68, y: 66 },
      { name: 'Ngaliema', x: 24, y: 56 },
    ],
  },
  Johannesburg: cityEntry(-26.2041, 28.0473, 'Sandton · Rosebank · Soweto'),
  Alger: cityEntry(36.7538, 3.0588, 'Alger-Centre · Hydra · Bab El Oued'),
  Luanda: cityEntry(-8.839, 13.2894, 'Ingombota · Maianga · Talatona'),
  Gaborone: cityEntry(-24.6282, 25.9231, 'CBD · Phase 2 · Broadhurst'),
  Ouagadougou: cityEntry(12.3714, -1.5197, 'Koulouba · Ouaga 2000 · Tampouy'),
  Gitega: cityEntry(-3.4264, 29.9306, 'Centre · Musinzira · Shatanya'),
  Praia: cityEntry(14.9331, -23.5133, 'Plateau · Achada Santo António · Palmarejo'),
  Moroni: cityEntry(-11.7172, 43.2473, 'Centre · Moroni-Nord · Mtsangani'),
  Brazzaville: cityEntry(-4.2634, 15.2429, 'Poto-Poto · Bacongo · Moungali'),
  Djibouti: cityEntry(11.8251, 42.5903, 'Plateau · Balbala · Heron'),
  'Le Caire': cityEntry(30.0444, 31.2357, 'Downtown · Zamalek · Maadi'),
  Asmara: cityEntry(15.3229, 38.9251, 'Centre · Tiravolo · Sembel'),
  Mbabane: cityEntry(-26.3054, 31.1367, 'Centre · Dalriach · Sidwashini'),
  'Addis-Abeba': cityEntry(9.032, 38.7469, 'Bole · Piassa · Kazanchis'),
  Libreville: cityEntry(0.4162, 9.4673, 'Centre-ville · Louis · Akanda'),
  Banjul: cityEntry(13.4549, -16.579, 'Banjul · Serrekunda · Fajara'),
  Accra: cityEntry(5.6037, -0.187, 'Osu · East Legon · Airport City'),
  Conakry: cityEntry(9.6412, -13.5784, 'Kaloum · Dixinn · Ratoma'),
  Bissau: cityEntry(11.8817, -15.6178, 'Centro · Bairro Militar · Bandim'),
  Malabo: cityEntry(3.7504, 8.7371, 'Centro · Malabo II · Ela Nguema'),
  Maseru: cityEntry(-29.3167, 27.4833, 'Central · Maseru West · Pioneer'),
  Monrovia: cityEntry(6.3156, -10.8074, 'Central · Sinkor · Congo Town'),
  Tripoli: cityEntry(32.8872, 13.1913, 'Centre · Hai Al-Andalus · Ben Ashour'),
  Antananarivo: cityEntry(-18.8792, 47.5079, 'Analakely · Ivandry · Isoraka'),
  Lilongwe: cityEntry(-13.9626, 33.7741, 'City Centre · Area 3 · Area 47'),
  Bamako: cityEntry(12.6392, -8.0029, 'ACI 2000 · Badalabougou · Hippodrome'),
  Rabat: cityEntry(34.0209, -6.8416, 'Agdal · Hassan · Hay Riad'),
  Port_Louis_alias: cityEntry(-20.1609, 57.5012, 'Centre · Caudan · Champ de Mars'),
  'Port-Louis': cityEntry(-20.1609, 57.5012, 'Centre · Caudan · Champ de Mars'),
  Nouakchott: cityEntry(18.0735, -15.9582, 'Tevragh-Zeina · Ksar · Arafat'),
  Maputo: cityEntry(-25.9692, 32.5732, 'Baixa · Polana · Sommerschield'),
  Windhoek: cityEntry(-22.5609, 17.0658, 'CBD · Klein Windhoek · Pioneerspark'),
  Niamey: cityEntry(13.5116, 2.1254, 'Plateau · Bobiel · Yantala'),
  Lagos: cityEntry(6.5244, 3.3792, 'Victoria Island · Ikoyi · Lekki'),
  Kampala: cityEntry(0.3476, 32.5825, 'Kololo · Nakasero · Ntinda'),
  Bangui: cityEntry(4.3947, 18.5582, 'Centre · Sica · PK5'),
  Kigali: cityEntry(-1.9441, 30.0619, 'Nyarugenge · Kimihurura · Kacyiru'),
  'São Tomé': cityEntry(0.3365, 6.7273, 'Centro · Marginal · Água Grande'),
  Victoria: cityEntry(-4.6191, 55.4513, 'Centre · Beau Vallon · Eden Island'),
  Freetown: cityEntry(8.4657, -13.2317, 'Central · Lumley · Aberdeen'),
  Mogadiscio: cityEntry(2.0469, 45.3182, 'Hamar Weyne · Hodan · Waberi'),
  Khartoum: cityEntry(15.5007, 32.5599, 'Central · Al Amarat · Bahri'),
  Djouba: cityEntry(4.8594, 31.5713, 'Juba Town · Munuki · Hai Malakal'),
  'Dar es Salaam': cityEntry(-6.7924, 39.2083, 'Posta · Masaki · Mikocheni'),
  "N'Djamena": cityEntry(12.1348, 15.0557, 'Centre · Sabangali · Klemat'),
  'N’Djamena': cityEntry(12.1348, 15.0557, 'Centre · Sabangali · Klemat'),
  'Lomé': cityEntry(6.1256, 1.2254, 'Centre · Tokoin · Bè'),
  Tunis: cityEntry(36.8065, 10.1815, 'Centre-ville · Lac · Menzah'),
  Lusaka: cityEntry(-15.3875, 28.3228, 'CBD · Kabulonga · Rhodes Park'),
  Harare: cityEntry(-17.8252, 31.0335, 'CBD · Borrowdale · Avondale'),
};

export function getCityCoords(city?: string | null): CityCoordInfo {
  if (!city) return CITY_COORDS.Dakar;
  if (CITY_COORDS[city]) return CITY_COORDS[city];
  const target = city.trim().toLowerCase();
  const match = Object.keys(CITY_COORDS).find((k) => k.toLowerCase() === target);
  return (match && CITY_COORDS[match]) || CITY_COORDS.Dakar;
}

export const COUNTRIES_CONFIG: CountryConfig[] = DEFAULT_COUNTRIES_CONFIG;

export const MEDICATION_CATEGORIES: MedicationCategory[] = [
  'Antibiotiques',
  'Antipaludiques',
  'Antalgiques',
  'Diabète & Cardio',
  'Pédiatrie',
  'Hydratation & Vitamines',
  'Respiratoire',
];

export const COURIERS: string[] = [
  'Coursier express Noka',
  'Livreur partenaire officine',
];

export interface EmergencyNumberItem {
  code: string;
  country: string;
  samu: string;
  fire: string;
  police: string;
}

export const EMERGENCY_NUMBERS: EmergencyNumberItem[] = [
  { code: 'SN', country: 'Sénégal', samu: '1515', fire: '18', police: '17' },
  { code: 'CI', country: 'Côte d’Ivoire', samu: '185', fire: '180', police: '111' },
  { code: 'CM', country: 'Cameroun', samu: '119', fire: '118', police: '117' },
  { code: 'BJ', country: 'Bénin', samu: '112', fire: '118', police: '117' },
  { code: 'KE', country: 'Kenya', samu: '999', fire: '999', police: '999' },
  { code: 'CD', country: 'RD Congo', samu: '112', fire: '118', police: '112' },
  { code: 'TG', country: 'Togo', samu: '112', fire: '118', police: '117' },
  { code: 'ML', country: 'Mali', samu: '15', fire: '18', police: '17' },
  { code: 'BF', country: 'Burkina Faso', samu: '112', fire: '18', police: '17' },
  { code: 'NG', country: 'Nigeria', samu: '112', fire: '112', police: '112' },
  { code: 'GH', country: 'Ghana', samu: '193', fire: '192', police: '191' },
  { code: 'MA', country: 'Maroc', samu: '15', fire: '15', police: '19' },
  { code: 'TN', country: 'Tunisie', samu: '190', fire: '198', police: '197' },
  { code: 'DZ', country: 'Algérie', samu: '14', fire: '14', police: '17' },
  { code: 'ZA', country: 'Afrique du Sud', samu: '10177', fire: '10177', police: '10111' },
  { code: 'EG', country: 'Égypte', samu: '123', fire: '180', police: '122' },
];

export const IMAGES = {
  heroPharmacy: heroPharmacyImg,
  deliveryCourier: deliveryCourierImg,
  mobilePayment: mobilePaymentImg,
  pharmacyCareTeam: pharmacyCareTeamImg,
  prescriptionMobile: prescriptionMobileImg,
  pharmacistAvatar: pharmacistAvatarImg,
};
