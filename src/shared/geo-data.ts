export interface IndiaSubdivision {
  code: string;
  name: string;
  type: 'state' | 'ut';
  capital: string;
  lat: number;
  lon: number;
}

// All 28 Indian States and 8 Union Territories (36 total)
export const INDIA_SUBDIVISIONS: IndiaSubdivision[] = [
  // 28 States
  { code: 'AP', name: 'Andhra Pradesh', type: 'state', capital: 'Amaravati', lat: 15.91, lon: 79.74 },
  { code: 'AR', name: 'Arunachal Pradesh', type: 'state', capital: 'Itanagar', lat: 28.22, lon: 94.73 },
  { code: 'AS', name: 'Assam', type: 'state', capital: 'Dispur', lat: 26.20, lon: 92.94 },
  { code: 'BR', name: 'Bihar', type: 'state', capital: 'Patna', lat: 25.10, lon: 85.31 },
  { code: 'CG', name: 'Chhattisgarh', type: 'state', capital: 'Raipur', lat: 21.28, lon: 81.87 },
  { code: 'GA', name: 'Goa', type: 'state', capital: 'Panaji', lat: 15.30, lon: 74.12 },
  { code: 'GJ', name: 'Gujarat', type: 'state', capital: 'Gandhinagar', lat: 22.26, lon: 71.19 },
  { code: 'HR', name: 'Haryana', type: 'state', capital: 'Chandigarh', lat: 29.06, lon: 76.09 },
  { code: 'HP', name: 'Himachal Pradesh', type: 'state', capital: 'Shimla', lat: 31.10, lon: 77.17 },
  { code: 'JH', name: 'Jharkhand', type: 'state', capital: 'Ranchi', lat: 23.61, lon: 85.28 },
  { code: 'KA', name: 'Karnataka', type: 'state', capital: 'Bengaluru', lat: 15.32, lon: 75.71 },
  { code: 'KL', name: 'Kerala', type: 'state', capital: 'Thiruvananthapuram', lat: 10.85, lon: 76.27 },
  { code: 'MP', name: 'Madhya Pradesh', type: 'state', capital: 'Bhopal', lat: 22.97, lon: 78.66 },
  { code: 'MH', name: 'Maharashtra', type: 'state', capital: 'Mumbai', lat: 19.75, lon: 75.71 },
  { code: 'MN', name: 'Manipur', type: 'state', capital: 'Imphal', lat: 24.66, lon: 93.91 },
  { code: 'ML', name: 'Meghalaya', type: 'state', capital: 'Shillong', lat: 25.47, lon: 91.37 },
  { code: 'MZ', name: 'Mizoram', type: 'state', capital: 'Aizawl', lat: 23.16, lon: 92.94 },
  { code: 'NL', name: 'Nagaland', type: 'state', capital: 'Kohima', lat: 26.16, lon: 94.56 },
  { code: 'OD', name: 'Odisha', type: 'state', capital: 'Bhubaneswar', lat: 20.95, lon: 85.10 },
  { code: 'PB', name: 'Punjab', type: 'state', capital: 'Chandigarh', lat: 31.15, lon: 75.34 },
  { code: 'RJ', name: 'Rajasthan', type: 'state', capital: 'Jaipur', lat: 27.02, lon: 74.22 },
  { code: 'SK', name: 'Sikkim', type: 'state', capital: 'Gangtok', lat: 27.53, lon: 88.51 },
  { code: 'TN', name: 'Tamil Nadu', type: 'state', capital: 'Chennai', lat: 11.13, lon: 78.66 },
  { code: 'TS', name: 'Telangana', type: 'state', capital: 'Hyderabad', lat: 18.11, lon: 79.02 },
  { code: 'TR', name: 'Tripura', type: 'state', capital: 'Agartala', lat: 23.94, lon: 91.99 },
  { code: 'UP', name: 'Uttar Pradesh', type: 'state', capital: 'Lucknow', lat: 26.85, lon: 80.95 },
  { code: 'UK', name: 'Uttarakhand', type: 'state', capital: 'Dehradun', lat: 30.07, lon: 79.02 },
  { code: 'WB', name: 'West Bengal', type: 'state', capital: 'Kolkata', lat: 22.99, lon: 87.85 },

  // 8 Union Territories
  { code: 'AN', name: 'Andaman and Nicobar Islands', type: 'ut', capital: 'Sri Vijaya Puram', lat: 11.74, lon: 92.66 },
  { code: 'CH', name: 'Chandigarh', type: 'ut', capital: 'Chandigarh', lat: 30.73, lon: 76.78 },
  { code: 'DN', name: 'Dadra and Nagar Haveli and Daman and Diu', type: 'ut', capital: 'Daman', lat: 20.40, lon: 72.83 },
  { code: 'DL', name: 'Delhi', type: 'ut', capital: 'New Delhi', lat: 28.61, lon: 77.21 },
  { code: 'JK', name: 'Jammu and Kashmir', type: 'ut', capital: 'Srinagar / Jammu', lat: 33.78, lon: 76.58 },
  { code: 'LA', name: 'Ladakh', type: 'ut', capital: 'Leh', lat: 34.15, lon: 77.58 },
  { code: 'LD', name: 'Lakshadweep', type: 'ut', capital: 'Kavaratti', lat: 10.57, lon: 72.64 },
  { code: 'PY', name: 'Puducherry', type: 'ut', capital: 'Puducherry', lat: 11.94, lon: 79.81 },
];

export interface GlobalHub {
  id: string;
  country: string;
  atlasName: string;
  city: string;
  regionCode: string;
  lat: number;
  lon: number;
  primary?: boolean;
}

export const GLOBAL_HUBS: GlobalHub[] = [
  { id: 'IN', country: 'India', atlasName: 'India', city: 'Mumbai', regionCode: 'ap-south-1', lat: 19.08, lon: 72.88, primary: true },
  { id: 'US', country: 'USA', atlasName: 'United States of America', city: 'N. Virginia', regionCode: 'us-east-1', lat: 38.90, lon: -77.04 },
  { id: 'SA', country: 'Saudi Arabia', atlasName: 'Saudi Arabia', city: 'Riyadh', regionCode: 'me-south-1', lat: 24.71, lon: 46.68 },
  { id: 'JP', country: 'Japan', atlasName: 'Japan', city: 'Tokyo', regionCode: 'ap-northeast-1', lat: 35.68, lon: 139.69 },
  { id: 'GB', country: 'UK', atlasName: 'United Kingdom', city: 'London', regionCode: 'eu-west-2', lat: 51.51, lon: -0.13 },
  { id: 'AE', country: 'UAE / Dubai', atlasName: 'United Arab Emirates', city: 'Dubai', regionCode: 'me-central-1', lat: 25.20, lon: 55.27 },
  { id: 'PK', country: 'Pakistan', atlasName: 'Pakistan', city: 'Karachi', regionCode: 'ap-south-2', lat: 24.86, lon: 67.01 },
  { id: 'SG', country: 'Singapore', atlasName: 'Singapore', city: 'Singapore', regionCode: 'ap-southeast-1', lat: 1.35, lon: 103.82 },
  { id: 'DE', country: 'Germany', atlasName: 'Germany', city: 'Frankfurt', regionCode: 'eu-central-1', lat: 50.11, lon: 8.68 },
];

export interface GlobalDataRoute {
  id: string;
  fromId: string;
  toId: string;
  label: string;
  regionCode: string;
  color: string;
  featured: boolean;
  /** Optional recipient TLD hints for grouping real PostgreSQL telemetry by corridor. */
  tldHints: string[];
}

export const GLOBAL_DATA_ROUTES: GlobalDataRoute[] = [
  {
    id: 'IN-US',
    fromId: 'IN',
    toId: 'US',
    label: 'India ↔ USA',
    regionCode: 'ap-south-1 ↔ us-east-1',
    color: '#38bdf8',
    featured: true,
    tldHints: ['.us', '.gov', '.edu'],
  },
  {
    id: 'IN-SA',
    fromId: 'IN',
    toId: 'SA',
    label: 'India ↔ Saudi Arabia',
    regionCode: 'ap-south-1 ↔ me-south-1',
    color: '#34d399',
    featured: true,
    tldHints: ['.sa'],
  },
  {
    id: 'IN-JP',
    fromId: 'IN',
    toId: 'JP',
    label: 'India ↔ Japan',
    regionCode: 'ap-south-1 ↔ ap-northeast-1',
    color: '#a78bfa',
    featured: true,
    tldHints: ['.jp', '.co.jp'],
  },
  {
    id: 'IN-GB',
    fromId: 'IN',
    toId: 'GB',
    label: 'India ↔ UK',
    regionCode: 'ap-south-1 ↔ eu-west-2',
    color: '#f472b6',
    featured: true,
    tldHints: ['.uk', '.co.uk'],
  },
  {
    id: 'IN-AE',
    fromId: 'IN',
    toId: 'AE',
    label: 'India ↔ UAE / Dubai',
    regionCode: 'ap-south-1 ↔ me-central-1',
    color: '#fbbf24',
    featured: true,
    tldHints: ['.ae'],
  },
  {
    id: 'IN-PK',
    fromId: 'IN',
    toId: 'PK',
    label: 'India ↔ Pakistan',
    regionCode: 'ap-south-1 ↔ ap-south-2',
    color: '#2dd4bf',
    featured: true,
    tldHints: ['.pk', '.com.pk'],
  },
  {
    id: 'IN-SG',
    fromId: 'IN',
    toId: 'SG',
    label: 'India ↔ Singapore',
    regionCode: 'ap-south-1 ↔ ap-southeast-1',
    color: '#818cf8',
    featured: false,
    tldHints: ['.sg', '.com.sg'],
  },
  {
    id: 'IN-DE',
    fromId: 'IN',
    toId: 'DE',
    label: 'India ↔ Germany',
    regionCode: 'ap-south-1 ↔ eu-central-1',
    color: '#fb7185',
    featured: false,
    tldHints: ['.de'],
  },
];

export const INDIA_CENTER = { lat: 21.8, lon: 79.0 };
export const WORLD_DEFAULT_CENTER = { lat: 21.0, lon: 68.0 };

export type TrafficRange = '1h' | '24h' | '7d' | '30d' | 'all';

export const TRAFFIC_RANGES: Array<{ id: TrafficRange; label: string }> = [
  { id: '1h', label: '1H' },
  { id: '24h', label: '24H' },
  { id: '7d', label: '7D' },
  { id: '30d', label: '30D' },
  { id: 'all', label: 'All' },
];
