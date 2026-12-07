import type { Listing } from '../beds24/client';
import site from '../content/generated/site';
import type { SeasonName } from '../content/names';
import type { Apartment, Language, Picture } from '../content/schema';
import { address, type Page } from './texts';

// What a page says of itself to search engines and link previews: its address without the query,
// its pictures (the link preview first, then the crops search engines may pick) and the home
// page's, for the business.
export interface About {
  title: string;
  description?: string;
  url: string;
  images: string[];
  hero: string[];
  alt?: string;
}

// The home page and an apartment's describe the business and the apartment in schema.org's terms;
// other pages describe nothing. An apartment with all that Google asks of a vacation rental is one.
export function structuredData(
  page: Page,
  language: Language,
  about: About,
  season: SeasonName,
  apartment: Apartment | undefined,
  listing: Listing | null,
) {
  if (page === 'home')
    return {
      ...business(language, about.hero),
      description: about.description,
      containsPlace: site.apartments.map((one) => ({
        '@type': 'Apartment',
        name: one.name,
        url: site.url + address(language, 'apartment', one.slug),
      })),
    };
  if (page !== 'apartment' || !apartment) return null;
  const pictures = apartment.pictures.filter((one) => !one.season || one.season === season);
  if (listing && precise(apartment.lat) && precise(apartment.lon) && pictures.length >= 8)
    return vacationRental(language, about, apartment, listing, pictures);
  return {
    '@type': 'Apartment',
    name: apartment.name,
    url: about.url,
    image: about.images,
    ...(about.description && { description: about.description }),
    ...(apartment.lat !== undefined && {
      geo: { '@type': 'GeoCoordinates', latitude: apartment.lat, longitude: apartment.lon },
    }),
    ...(listing && {
      occupancy: { '@type': 'QuantitativeValue', maxValue: listing.maxPeople },
      numberOfBedrooms: listing.bedrooms,
      ...(listing.size && { floorSize: squareMetres(listing.size) }),
    }),
    containedInPlace: business(language, about.hero),
  };
}

// Google's vacation rental: at least eight pictures, coordinates to five decimals and the most
// guests are required, the rest is what Beds24 knows. Its amenities take Google's own names.
function vacationRental(
  language: Language,
  about: About,
  apartment: Apartment,
  listing: Listing,
  pictures: Picture[],
) {
  const codes = listing.features.flat();
  const has = (code: string) => codes.includes(code);
  const { street, city, postcode, country } = listing.address;
  const beds = [...new Set(codes.filter((code) => code.startsWith('BED_')))].map((code) => ({
    '@type': 'BedDetails',
    numberOfBeds: codes.filter((one) => one === code).length,
    // BED_DOUBLE is Double, as Google names it.
    typeOfBed: code[4] + code.slice(5).toLowerCase(),
  }));
  const amenities: [string, boolean | string][] = [
    ...new Set(codes.flatMap((code) => amenityNames[code] ?? [])),
  ].map((name) => [name, true]);
  if (has('PARKING_PAID')) amenities.push(['parkingType', 'Paid']);
  const bathrooms = listing.features.filter(([code]) => code === 'BATHROOM').length;
  return {
    '@type': 'VacationRental',
    additionalType: 'Apartment',
    name: apartment.name,
    identifier: apartment.slug,
    url: about.url,
    image: [...about.images, ...pictures.map(largest)],
    ...(about.description && { description: about.description }),
    latitude: apartment.lat,
    longitude: apartment.lon,
    ...(street && {
      address: {
        '@type': 'PostalAddress',
        streetAddress: street,
        ...(postcode && { postalCode: postcode }),
        ...(city && { addressLocality: city }),
        ...(country && { addressCountry: country }),
      },
    }),
    ...(listing.checkIn.from && { checkinTime: `${listing.checkIn.from}:00` }),
    ...(listing.checkOut && { checkoutTime: `${listing.checkOut}:00` }),
    knowsLanguage: site.languages.map((one) => one.tag),
    containsPlace: {
      '@type': 'Accommodation',
      additionalType: 'EntirePlace',
      occupancy: { '@type': 'QuantitativeValue', value: listing.maxPeople },
      numberOfBedrooms: listing.bedrooms,
      ...(bathrooms && { numberOfBathroomsTotal: bathrooms }),
      ...(beds.length && { bed: beds }),
      ...(listing.size && { floorSize: squareMetres(listing.size) }),
      ...(amenities.length && {
        amenityFeature: amenities.map(([name, value]) => ({
          '@type': 'LocationFeatureSpecification',
          name,
          value,
        })),
      }),
      ...(has('PETS_NOT_ALLOWED') && { petsAllowed: false }),
      ...(has('SMOKING_NOT_ALLOWED') && { smokingAllowed: false }),
    },
    containedInPlace: business(language, about.hero),
  };
}

// Beds24's codes that Google's vacation rentals name, by their name there; only codes seen on the
// wire are listed.
const amenityNames: Record<string, string> = {
  BALCONY: 'balcony',
  ELEVATOR: 'elevator',
  HEATING: 'heating',
  KITCHEN: 'kitchen',
  MICROWAVE: 'microwave',
  OVEN: 'ovenStove',
  STOVE: 'ovenStove',
  TV: 'tv',
  WASHER: 'washerDryer',
  WIFI: 'wifi',
};

const precise = (degrees?: number) =>
  degrees !== undefined && (String(degrees).split('.')[1]?.length ?? 0) >= 5;

const largest = ({ sources }: Picture) =>
  site.url + sources.reduce((one, other) => (other.width > one.width ? other : one)).url;

const squareMetres = (value: number) => ({ '@type': 'QuantitativeValue', value, unitCode: 'MTK' });

// The business as schema.org describes a place that lets rooms, by the site's name and the
// contact's, with the home page's pictures.
function business(language: Language, image: string[]) {
  const { name, address: postal, phone, email } = site.contact;
  return {
    '@type': 'LodgingBusiness',
    name: site.name,
    ...(name && name !== site.name && { legalName: name }),
    url: site.url + address(language, 'home'),
    image,
    ...(phone && { telephone: phone }),
    ...(email && { email }),
    address: {
      '@type': 'PostalAddress',
      streetAddress: postal.street,
      postalCode: postal.postalCode,
      addressLocality: postal.locality,
      addressCountry: postal.country,
    },
  };
}
