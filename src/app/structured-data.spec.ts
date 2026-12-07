import type { Listing } from '../beds24/client';
import site from '../content/generated/site';
import { structuredData, type About } from './structured-data';

describe('structuredData', () => {
  const [language] = site.languages;
  const ahorn = site.apartments.find(({ slug }) => slug === 'ahorn')!;
  const about: About = {
    title: 'Ahorn',
    description: 'For six',
    url: 'https://example.com/ahorn',
    images: ['https://example.com/preview.jpg'],
    hero: ['https://example.com/hero.jpg'],
  };
  const listing: Listing = {
    maxPeople: 6,
    asksChildren: true,
    size: 96,
    bedrooms: 2,
    address: { street: 'Musterweg 7', city: 'Saalbach', postcode: '5753', country: 'AT' },
    permit: '',
    checkIn: { from: '16:00', until: '20:00' },
    checkOut: '10:00',
    features: [
      ['WIFI'],
      ['OVEN'],
      ['STOVE'],
      ['PARKING_PAID'],
      ['PETS_NOT_ALLOWED'],
      ['BOOT_DRYER'],
      ['BEDROOM', 'BED_DOUBLE'],
      ['BEDROOM', 'BED_SINGLE', 'BED_SINGLE'],
      ['BATHROOM', 'BATH_SHOWER'],
    ],
    texts: {},
  };
  const winter = ahorn.pictures.filter((one) => one.season !== 'summer');
  const data = (apartment = ahorn, room: Listing | null = listing) =>
    structuredData('apartment', language, about, 'winter', apartment, room) as Record<
      string,
      unknown
    >;

  it('names the business by the site and the contact by its legal name', () => {
    expect(structuredData('home', language, about, 'winter', undefined, null)).toMatchObject({
      '@type': 'LodgingBusiness',
      name: site.name,
      legalName: site.contact.name,
    });
  });

  it('describes an apartment with all Google asks for as a vacation rental', () => {
    expect(winter.length).toBeGreaterThanOrEqual(8);
    const rental = data();
    expect(rental).toMatchObject({
      '@type': 'VacationRental',
      additionalType: 'Apartment',
      name: 'Ahorn',
      identifier: 'ahorn',
      latitude: ahorn.lat,
      longitude: ahorn.lon,
      address: { streetAddress: 'Musterweg 7', postalCode: '5753', addressCountry: 'AT' },
      checkinTime: '16:00:00',
      checkoutTime: '10:00:00',
      knowsLanguage: site.languages.map(({ tag }) => tag),
      containsPlace: {
        '@type': 'Accommodation',
        additionalType: 'EntirePlace',
        occupancy: { value: 6 },
        numberOfBedrooms: 2,
        numberOfBathroomsTotal: 1,
        bed: [
          { '@type': 'BedDetails', numberOfBeds: 1, typeOfBed: 'Double' },
          { '@type': 'BedDetails', numberOfBeds: 2, typeOfBed: 'Single' },
        ],
        floorSize: { value: 96, unitCode: 'MTK' },
        amenityFeature: [
          { '@type': 'LocationFeatureSpecification', name: 'wifi', value: true },
          { '@type': 'LocationFeatureSpecification', name: 'ovenStove', value: true },
          { '@type': 'LocationFeatureSpecification', name: 'parkingType', value: 'Paid' },
        ],
        petsAllowed: false,
      },
    });
    // The link preview first, then every picture of the season.
    expect(rental['image']).toHaveLength(1 + winter.length);
    expect(rental['containsPlace']).not.toHaveProperty('smokingAllowed');
  });

  it('keeps an apartment one without the listing, eight pictures or precise coordinates', () => {
    const plain = (apartment = ahorn, room: Listing | null = listing) =>
      data(apartment, room)['@type'];
    expect(plain(ahorn, null)).toBe('Apartment');
    expect(plain({ ...ahorn, pictures: winter.slice(0, 7) })).toBe('Apartment');
    expect(plain({ ...ahorn, lat: 47.3886 })).toBe('Apartment');
    expect(plain({ ...ahorn, lat: undefined, lon: undefined })).toBe('Apartment');
  });
});
