import type { Option, RegistrationOptions } from './types';

/**
 * Built-in copy of the choice lists in backend/profiles/options.py. The API's
 * GET /api/registration/options/ replaces these when it answers, so options an
 * admin adds (e.g. a new specialization) show up without a frontend release.
 */

const pairs = (list: [string, string][]): Option[] => list.map(([value, label]) => ({ value, label }));

export const DEFAULT_OPTIONS: RegistrationOptions = {
  specializations: {
    model: pairs([
      ['fashion', 'Fashion'],
      ['editorial', 'Editorial'],
      ['runway', 'Runway'],
      ['commercial', 'Commercial'],
      ['beauty', 'Beauty'],
      ['e-commerce', 'E-commerce'],
      ['lifestyle', 'Lifestyle'],
      ['fitness', 'Fitness'],
      ['parts', 'Parts Modeling'],
      ['other', 'Other'],
    ]),
    photographer: pairs([
      ['fashion', 'Fashion'],
      ['editorial', 'Editorial'],
      ['beauty', 'Beauty'],
      ['advertising', 'Advertising'],
      ['commercial', 'Commercial'],
      ['e-commerce', 'E-commerce'],
      ['portrait', 'Portrait'],
      ['lifestyle', 'Lifestyle'],
      ['product', 'Product'],
      ['events', 'Events'],
      ['other', 'Other'],
    ]),
    videomaker: pairs([
      ['fashion-films', 'Fashion Films'],
      ['commercial', 'Commercial Video'],
      ['advertising', 'Advertising'],
      ['editorial', 'Editorial Video'],
      ['social-media', 'Social Media Content'],
      ['behind-the-scenes', 'Behind the Scenes'],
      ['music-videos', 'Music Videos'],
      ['events', 'Events'],
      ['brand-campaigns', 'Brand Campaigns'],
      ['other', 'Other'],
    ]),
    agency: pairs([
      ['fashion', 'Fashion'],
      ['editorial', 'Editorial'],
      ['runway', 'Runway'],
      ['commercial', 'Commercial'],
      ['beauty', 'Beauty'],
      ['lifestyle', 'Lifestyle'],
      ['fitness', 'Fitness'],
      ['creatives', 'Photographers & Creatives'],
      ['other', 'Other'],
    ]),
  },
  experience_levels: pairs([
    ['new-face', 'New face'],
    ['developing', 'Developing (under 2 years)'],
    ['experienced', 'Experienced (2–5 years)'],
    ['professional', 'Established professional (5+ years)'],
  ]),
  travel_availability: pairs([
    ['local', 'Local only'],
    ['national', 'Within my country'],
    ['international', 'International'],
  ]),
  availability_status: pairs([
    ['available', 'Available for work'],
    ['limited', 'Limited availability'],
    ['unavailable', 'Not currently available'],
  ]),
  hair_colors: pairs([
    ['black', 'Black'],
    ['dark-brown', 'Dark brown'],
    ['brown', 'Brown'],
    ['light-brown', 'Light brown'],
    ['blonde', 'Blonde'],
    ['red', 'Red'],
    ['auburn', 'Auburn'],
    ['grey', 'Grey'],
    ['white', 'White'],
    ['bald', 'Bald / shaved'],
    ['other', 'Other'],
  ]),
  eye_colors: pairs([
    ['brown', 'Brown'],
    ['hazel', 'Hazel'],
    ['amber', 'Amber'],
    ['green', 'Green'],
    ['blue', 'Blue'],
    ['grey', 'Grey'],
    ['other', 'Other'],
  ]),
  clothing_sizes: ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'].map((s) => ({ value: s, label: s })),
  studio_availability: pairs([
    ['own-studio', 'I have my own studio'],
    ['studio-access', 'I can book a studio'],
    ['outside-locations', 'Outside locations'],
  ]),
  agency_types: pairs([
    ['model-management', 'Model management'],
    ['mother-agency', 'Mother agency'],
    ['talent-agency', 'Talent agency'],
    ['creative-agency', 'Creative / artist agency'],
    ['production', 'Production agency'],
    ['other', 'Other'],
  ]),
  agency_boards: pairs([
    ['petite', 'Petite'],
    ['curve', 'Curve'],
    ['alternative', 'Alternative'],
    ['tattoo-piercing', 'Tattoo / Piercing'],
    ['black', 'Black'],
    ['asian', 'Asian'],
    ['baby', 'Baby'],
    ['kids', 'Kids'],
    ['teen', 'Teen'],
    ['senior', 'Senior'],
  ]),
  agency_business_categories: pairs([
    ['fashion-editorial', 'Fashion / Editorial'],
    ['runway', 'Runway / Catwalk'],
    ['commercial', 'Commercial'],
    ['lifestyle', 'Lifestyle'],
    ['luxury', 'Luxury'],
    ['e-commerce', 'E-commerce / Catalogue'],
    ['beauty', 'Beauty / Cosmetics'],
    ['hair', 'Hair'],
    ['lingerie', 'Lingerie / Underwear'],
    ['swimwear', 'Swimwear'],
    ['bridal', 'Bridal'],
    ['sports', 'Sports / Activewear'],
    ['fit-model', 'Fit Model / Fitting'],
    ['parts-model', 'Parts Model'],
    ['showroom', 'Showroom'],
    ['promotional', 'Promotional / Event'],
    ['talent', 'Talent'],
    ['creator', 'Creator / Influencer'],
    ['hostess', 'Hostess'],
  ]),
  business_categories: pairs([
    ['fashion-brand', 'Fashion brand'],
    ['retail', 'Retail / e-commerce'],
    ['beauty', 'Beauty & cosmetics'],
    ['advertising', 'Advertising agency'],
    ['production', 'Production company'],
    ['media', 'Magazine / media'],
    ['events', 'Events'],
    ['other', 'Other'],
  ]),
  // ISO 3166-1 alpha-2; same list as the backend.
  country_codes: (
    'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR ' +
    'BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ ' +
    'EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW ' +
    'GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY ' +
    'KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV ' +
    'MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY ' +
    'QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG ' +
    'TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'
  ).split(' '),
};

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });

/** Countries as sorted options, named in English. */
export function countryOptions(codes: string[]): Option[] {
  return codes
    .map((code) => ({ value: code, label: regionNames.of(code) ?? code }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export const labelFor = (options: Option[], value: unknown) =>
  options.find((o) => o.value === value)?.label ?? String(value ?? '');
