import seed from './data.json' with { type: 'json' };

export const languages = ['de', 'en'] as const;
export type Text = Record<(typeof languages)[number], string>;

export interface Room {
  id: number;
  name: string;
  maxPeople: number;
  maxAdult: number | null;
  maxChildren: number | null;
  roomSize: number;
  featureCodes: string[][];
  prices: Record<'summer' | 'winter' | 'peak', number>;
  bookedOutInWinter?: boolean;
  // Only the texts the site reads; the others are sent empty.
  texts: Record<'contentHeadline' | 'roomDescription', Text>;
}

export interface Property {
  id: number;
  name: string;
  address: string;
  permit?: string;
  latitude: number;
  longitude: number;
  featureCodes: string[];
  texts: Record<'houseRules', Text> & Partial<Record<`customQuestion${number}`, Text>>;
  // The questions asked, in their order: a guest field's usage, or a custom question's usage and
  // type, such as "optional tickBox". Every other one is not used.
  questions: Partial<Record<string, string>>;
  bookingRules: object;
  // A summer week the hosts keep for themselves: from the first Saturday on or after this day,
  // closed by an exceptional blackout of the booking page.
  ownWeek?: { month: number; day: number };
  paymentCollection: object;
  rooms: Room[];
}

interface Seed {
  bookingPageMultiplier: string;
  leadTimeDays: number;
  tax: { amount: number; name: Text };
  properties: Property[];
}

export const day = 86_400_000;
export const iso = (time: number) => new Date(time).toISOString().slice(0, 10);

// Firn & Farn does not exist: the houses, their positions, the prices and the tax are invented.
export const { bookingPageMultiplier, leadTimeDays, tax, properties }: Seed = seed;

// The rooms a query names by their property's ID and their own, each with its property; without
// either, every one.
export const roomsAsked = (query: URLSearchParams) => {
  const propertyIds = query.getAll('propertyId').map(Number);
  const roomIds = query.getAll('roomId').map(Number);
  return properties
    .filter((property) => !propertyIds.length || propertyIds.includes(property.id))
    .flatMap((property) =>
      property.rooms
        .filter((room) => !roomIds.length || roomIds.includes(room.id))
        .map((room) => ({ property, room })),
    );
};
