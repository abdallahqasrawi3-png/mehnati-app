export type Me = {
  id: number;
  email: string;
  full_name: string;
  phone: string;
  city: number | null;
  city_name: string | null;
  roles: string[];
  is_staff: boolean;
  business_profile_id: number | null;
  supplier_profile_id: number | null;
  /** The fields below are missing on servers older than the approvals update. */
  business_status?: ProfileStatus | null;
  supplier_status?: ProfileStatus | null;
  active_role?: '' | 'customer' | 'business' | 'supplier';
};

export type ProfileStatus = 'pending' | 'active' | 'rejected' | 'suspended';

export type Category = { id: number; name: string; kind: 'offer' | 'material'; icon: string };
export type Area = { id: number; name: string };
export type City = { id: number; name: string; areas: Area[] };
export type Img = { id: number; image: string };

export type BusinessCard = {
  id: number;
  name: string;
  city_name: string;
  area_name: string | null;
  rating_avg: string;
  rating_count: number;
  pickup_available: boolean;
  delivery_available: boolean;
  logo: string | null;
  is_licensed?: boolean;
};

export type Offer = {
  id: number;
  title: string;
  description: string;
  specifications?: string;
  category: Category;
  offer_type: 'ready' | 'made_to_order' | 'service';
  offer_type_display: string;
  price: string;
  price_unit: string;
  preparation_days: number;
  service_duration: string;
  is_available: boolean;
  available_quantity: number | null;
  is_orderable: boolean;
  images: Img[];
  business: BusinessCard;
};

export type SupplierCard = {
  id: number;
  name: string;
  city_name: string;
  area_name: string | null;
  pickup_available: boolean;
  delivery_available: boolean;
  delivery_cost: string | null;
  delivery_days: number | null;
  logo: string | null;
  supplier_type?: 'direct' | 'intermediary' | 'both';
  supplier_type_display?: string;
  is_licensed?: boolean;
};

export type Material = {
  id: number;
  title: string;
  description: string;
  specifications: string;
  origin_name?: string;
  category: Category;
  unit: string;
  unit_display: string;
  price: string;
  available_quantity: string;
  min_order_quantity: string;
  preparation_days: number;
  is_available: boolean;
  images: Img[];
  supplier: SupplierCard;
};

export type Paged<T> = { count: number; next: string | null; previous: string | null; results: T[] };

export type Address = {
  id: number;
  label: string;
  recipient_name: string;
  phone: string;
  city: number;
  city_name: string;
  area: number | null;
  area_name: string | null;
  street: string;
  building: string;
  floor: string;
  apartment: string;
  landmark: string;
  details: string;
  latitude: number | null;
  longitude: number | null;
  full_text: string;
  map_url: string | null;
};

export type SalePoint = {
  id: number;
  business: number;
  business_name: string;
  name: string;
  kind: 'shop' | 'home' | 'bazaar' | 'exhibition';
  kind_display: string;
  city: number;
  city_name: string;
  area: number | null;
  area_name: string | null;
  address: string;
  hours: string;
  phone: string;
  latitude: number | null;
  longitude: number | null;
  map_url: string | null;
  starts_on: string | null;
  ends_on: string | null;
};

export type License = {
  id: number;
  role: 'business' | 'supplier';
  role_display: string;
  number: string;
  issuer: string;
  expires_on: string | null;
  image_url: string;
  status: 'pending' | 'approved' | 'rejected';
  status_display: string;
  admin_note: string;
  created_at: string;
};

export type Task = {
  kind: 'sales' | 'purchase';
  role: 'seller' | 'buyer';
  id: number;
  action: string;
  label: string;
  other: string;
  status_display: string;
  total: string;
  created_at: string;
};

export type SourcingOffer = {
  id: number;
  supplier: SupplierCard;
  unit_price: string;
  total: string;
  delivery_days: number;
  origin_name: string;
  note: string;
  is_accepted: boolean;
  purchase_order: number | null;
};

export type SourcingRequest = {
  id: number;
  business_name: string;
  city_name: string;
  title: string;
  details: string;
  category: number | null;
  category_name: string | null;
  quantity: string;
  unit: string;
  unit_display: string;
  needed_by: string | null;
  status: 'open' | 'agreed' | 'closed';
  status_display: string;
  is_mine: boolean;
  offers: SourcingOffer[];
  offers_count: number;
};
