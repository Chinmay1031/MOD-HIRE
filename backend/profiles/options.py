"""
Fixed choice lists used by registration, plus the default specializations.

Specializations are stored in the database (profiles.Specialization) so they
can be added, renamed or retired from the admin; DEFAULT_SPECIALIZATIONS only
seeds missing ones after `migrate` (see apps.py). The other lists are short,
stable vocabularies and live here.

The frontend has a matching copy in src/features/registration/options.ts and
also reads GET /api/registration/options/, which wins when available.
"""

DEFAULT_SPECIALIZATIONS = {
    'model': [
        ('fashion', 'Fashion'),
        ('editorial', 'Editorial'),
        ('runway', 'Runway'),
        ('commercial', 'Commercial'),
        ('beauty', 'Beauty'),
        ('e-commerce', 'E-commerce'),
        ('lifestyle', 'Lifestyle'),
        ('fitness', 'Fitness'),
        ('parts', 'Parts Modeling'),
        ('other', 'Other'),
    ],
    'photographer': [
        ('fashion', 'Fashion'),
        ('editorial', 'Editorial'),
        ('beauty', 'Beauty'),
        ('advertising', 'Advertising'),
        ('commercial', 'Commercial'),
        ('e-commerce', 'E-commerce'),
        ('portrait', 'Portrait'),
        ('lifestyle', 'Lifestyle'),
        ('product', 'Product'),
        ('events', 'Events'),
        ('other', 'Other'),
    ],
    'videomaker': [
        ('fashion-films', 'Fashion Films'),
        ('commercial', 'Commercial Video'),
        ('advertising', 'Advertising'),
        ('editorial', 'Editorial Video'),
        ('social-media', 'Social Media Content'),
        ('behind-the-scenes', 'Behind the Scenes'),
        ('music-videos', 'Music Videos'),
        ('events', 'Events'),
        ('brand-campaigns', 'Brand Campaigns'),
        ('other', 'Other'),
    ],
    'agency': [
        ('fashion', 'Fashion'),
        ('editorial', 'Editorial'),
        ('runway', 'Runway'),
        ('commercial', 'Commercial'),
        ('beauty', 'Beauty'),
        ('lifestyle', 'Lifestyle'),
        ('fitness', 'Fitness'),
        ('creatives', 'Photographers & Creatives'),
        ('other', 'Other'),
    ],
}

EXPERIENCE_LEVELS = [
    ('new-face', 'New face'),
    ('developing', 'Developing (under 2 years)'),
    ('experienced', 'Experienced (2–5 years)'),
    ('professional', 'Established professional (5+ years)'),
]

TRAVEL_AVAILABILITY = [
    ('local', 'Local only'),
    ('national', 'Within my country'),
    ('international', 'International'),
]

AVAILABILITY_STATUS = [
    ('available', 'Available for work'),
    ('limited', 'Limited availability'),
    ('unavailable', 'Not currently available'),
]

HAIR_COLORS = [
    ('black', 'Black'),
    ('dark-brown', 'Dark brown'),
    ('brown', 'Brown'),
    ('light-brown', 'Light brown'),
    ('blonde', 'Blonde'),
    ('red', 'Red'),
    ('auburn', 'Auburn'),
    ('grey', 'Grey'),
    ('white', 'White'),
    ('bald', 'Bald / shaved'),
    ('other', 'Other'),
]

EYE_COLORS = [
    ('brown', 'Brown'),
    ('hazel', 'Hazel'),
    ('amber', 'Amber'),
    ('green', 'Green'),
    ('blue', 'Blue'),
    ('grey', 'Grey'),
    ('other', 'Other'),
]

CLOTHING_SIZES = [(s, s) for s in ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL']]

STUDIO_AVAILABILITY = [
    ('own-studio', 'I have my own studio'),
    ('studio-access', 'I can book a studio'),
    ('outside-locations', 'Outside locations'),
]

AGENCY_TYPES = [
    ('model-management', 'Model management'),
    ('mother-agency', 'Mother agency'),
    ('talent-agency', 'Talent agency'),
    ('creative-agency', 'Creative / artist agency'),
    ('production', 'Production agency'),
    ('other', 'Other'),
]

AGENCY_BOARDS = [
    ('petite', 'Petite'),
    ('curve', 'Curve'),
    ('alternative', 'Alternative'),
    ('tattoo-piercing', 'Tattoo / Piercing'),
    ('black', 'Black'),
    ('asian', 'Asian'),
    ('baby', 'Baby'),
    ('kids', 'Kids'),
    ('teen', 'Teen'),
    ('senior', 'Senior'),
]

AGENCY_BUSINESS_CATEGORIES = [
    ('fashion-editorial', 'Fashion / Editorial'),
    ('runway', 'Runway / Catwalk'),
    ('commercial', 'Commercial'),
    ('lifestyle', 'Lifestyle'),
    ('luxury', 'Luxury'),
    ('e-commerce', 'E-commerce / Catalogue'),
    ('beauty', 'Beauty / Cosmetics'),
    ('hair', 'Hair'),
    ('lingerie', 'Lingerie / Underwear'),
    ('swimwear', 'Swimwear'),
    ('bridal', 'Bridal'),
    ('sports', 'Sports / Activewear'),
    ('fit-model', 'Fit Model / Fitting'),
    ('parts-model', 'Parts Model'),
    ('showroom', 'Showroom'),
    ('promotional', 'Promotional / Event'),
    ('talent', 'Talent'),
    ('creator', 'Creator / Influencer'),
    ('hostess', 'Hostess'),
]

BUSINESS_CATEGORIES = [
    ('fashion-brand', 'Fashion brand'),
    ('retail', 'Retail / e-commerce'),
    ('beauty', 'Beauty & cosmetics'),
    ('advertising', 'Advertising agency'),
    ('production', 'Production company'),
    ('media', 'Magazine / media'),
    ('events', 'Events'),
    ('other', 'Other'),
]

CLIENT_TYPES = [
    ('private', 'Private client'),
    ('company', 'Company / Brand / Production'),
]

# Hosts accepted for showreels and video links. Only links are stored; nothing
# from these sites is embedded as HTML.
VIDEO_HOSTS = {
    'youtube.com': 'youtube',
    'www.youtube.com': 'youtube',
    'm.youtube.com': 'youtube',
    'youtu.be': 'youtube',
    'vimeo.com': 'vimeo',
    'www.vimeo.com': 'vimeo',
    'player.vimeo.com': 'vimeo',
}
INSTAGRAM_HOSTS = {'instagram.com', 'www.instagram.com'}

# ISO 3166-1 alpha-2. Names are rendered by the frontend (Intl.DisplayNames).
COUNTRY_CODES = frozenset(
    'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR '
    'BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ '
    'EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW '
    'GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY '
    'KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV '
    'MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY '
    'QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG '
    'TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split()
)


def as_options(pairs):
    return [{'value': value, 'label': label} for value, label in pairs]
