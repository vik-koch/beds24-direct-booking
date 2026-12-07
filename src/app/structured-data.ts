import type { Listing } from '../beds24/client';
import site from '../content/generated/site';
import type { Language, Site } from '../content/schema';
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
// other pages describe nothing.
export function structuredData(
  page: Page,
  language: Language,
  about: About,
  apartment: Site['apartments'][number] | undefined,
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
      ...(listing.size && {
        floorSize: { '@type': 'QuantitativeValue', value: listing.size, unitCode: 'MTK' },
      }),
    }),
    containedInPlace: business(language, about.hero),
  };
}

// The business as schema.org describes a place that lets rooms, from the contact, with the home
// page's pictures.
function business(language: Language, image: string[]) {
  const { name = site.name, address: postal, phone, email } = site.contact;
  return {
    '@type': 'LodgingBusiness',
    name,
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
