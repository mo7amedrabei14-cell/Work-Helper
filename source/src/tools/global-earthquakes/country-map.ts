// The supplied bilingual location dictionary. More specific region names are
// deliberately kept beside country names; resolveLocation() uses the longest
// complete phrase so "SOUTH SANDWICH ISLANDS" wins over the generic "ISLANDS".
const RAW = String.raw`
ARUBA|أروبا
AFGHANISTAN|أفغانستان
ANGOLA|أنغولا
ANGUILLA|أنغويلا
ÅLAND ISLANDS|جزر آلاند
ALBANIA|ألبانيا
ANDORRA|أندورا
UNITED ARAB EMIRATES|الإمارات العربية المتحدة
ARGENTINA|الأرجنتين
ARMENIA|أرمينيا
AMERICAN SAMOA|ساموا الأمريكية
ANTARCTICA|أنتاركتيكا
FRENCH SOUTHERN TERRITORIES|فرنسا
ANTIGUA AND BARBUDA|أنتيغوا وبربودا
AUSTRALIA|أستراليا
AUSTRIA|النمسا
AZERBAIJAN|أذربيجان
BURUNDI|بوروندي
BELGIUM|بلجيكا
BENIN|بنين
BONAIRE, SINT EUSTATIUS AND SABA|هولندا الكاريبية
BURKINA FASO|بوركينا فاسو
BANGLADESH|بنغلاديش
BULGARIA|بلغاريا
BAHRAIN|البحرين
BAHAMAS|جزر البهاما
BOSNIA AND HERZEGOVINA|البوسنة والهرسك
SAINT BARTHÉLEMY|سان بارتليمي
BELARUS|بيلاروسيا
BELIZE|بليز
BERMUDA|برمودا
BOLIVIA|بوليفيا
BRAZIL|البرازيل
BARBADOS|بربادوس
BRUNEI DARUSSALAM|بروناي
BHUTAN|بوتان
BOUVET ISLAND|جزيرة بوفيه
BOTSWANA|بوتسوانا
CENTRAL AFRICAN REPUBLIC|جمهورية أفريقيا الوسطى
CANADA|كندا
COCOS (KEELING) ISLANDS|جزر كوكوس (كيلينغ)
SWITZERLAND|سويسرا
CHILE|تشيلي
CHINA|الصين
CÔTE D'IVOIRE|ساحل العاج
CAMEROON|الكاميرون
CONGO, THE DEMOCRATIC REPUBLIC OF THE|الكونغو - كينشاسا
CONGO|الكونغو - برازافيل
COOK ISLANDS|جزر كوك
COLOMBIA|كولومبيا
COMOROS|جزر القمر
CABO VERDE|الرأس الأخضر
COSTA RICA|كوستاريكا
CUBA|كوبا
CURAÇAO|كوراساو
CHRISTMAS ISLAND|جزيرة كريسماس
CAYMAN ISLANDS|جزر كايمان
CYPRUS|قبرص
CZECHIA|التشيك
GERMANY|ألمانيا
DJIBOUTI|جيبوتي
DOMINICA|دومينيكا
DENMARK|الدانمرك
DOMINICAN REPUBLIC|جمهورية الدومينيكان
ALGERIA|الجزائر
ECUADOR|الإكوادور
EGYPT|مصر
ERITREA|إريتريا
WESTERN SAHARA|الصحراء الغربية
SPAIN|إسبانيا
ESTONIA|إستونيا
ETHIOPIA|إثيوبيا
FINLAND|فنلندا
FIJI|فيجي
FALKLAND ISLANDS (MALVINAS)|جزر فوكلاند
FRANCE|فرنسا
FAROE ISLANDS|جزر فارو
MICRONESIA, FEDERATED STATES OF|ميكرونيزيا
GABON|الغابون
UNITED KINGDOM|المملكة المتحدة
GEORGIA|جورجيا
GUERNSEY|غيرنزي
GHANA|غانا
GIBRALTAR|جبل طارق
GUINEA|غينيا
GUADELOUPE|غوادلوب
GAMBIA|غامبيا
GUINEA-BISSAU|غينيا بيساو
EQUATORIAL GUINEA|غينيا الاستوائية
GREECE|اليونان
GRENADA|غرينادا
GREENLAND|غرينلاند
GUATEMALA|غواتيمالا
FRENCH GUIANA|غويانا الفرنسية
GUAM|جزيرة جوام
GUYANA|غيانا
HONG KONG|هونغ كونغ الصينية (منطقة إدارية خاصة)
HEARD ISLAND AND MCDONALD ISLANDS|جزيرة هيرد وجزر ماكدونالد
HONDURAS|هندوراس
CROATIA|كرواتيا
HAITI|هايتي
HUNGARY|هنغاريا
INDONESIA|إندونيسيا
ISLE OF MAN|جزيرة مان
INDIA|الهند
BRITISH INDIAN OCEAN TERRITORY|الإقليم البريطاني في المحيط الهندي
IRELAND|أيرلندا
IRAN|إيران
IRAQ|العراق
ICELAND|آيسلندا
ISRAEL|إسرائيل
ITALY|إيطاليا
JAMAICA|جامايكا
JERSEY|جيرسي
JORDAN|الأردن
JAPAN|اليابان
KAZAKHSTAN|كازاخستان
KENYA|كينيا
KYRGYZSTAN|قيرغيزستان
CAMBODIA|كمبوديا
KIRIBATI|كيريباتي
SAINT KITTS AND NEVIS|سانت كيتس ونيفيس
KOREA|كوريا الجنوبية
KUWAIT|الكويت
LAO PEOPLE'S DEMOCRATIC REPUBLIC|لاوس
LEBANON|لبنان
LIBERIA|ليبيريا
LIBYA|ليبيا
SAINT LUCIA|سانت لوسيا
LIECHTENSTEIN|ليختنشتاين
SRI LANKA|سريلانكا
LESOTHO|ليسوتو
LITHUANIA|ليتوانيا
LUXEMBOURG|لوكسمبورغ
LATVIA|لاتفيا
MACAO|منطقة ماكاو الإدارية الخاصة
SAINT MARTIN|سان مارتن
MOROCCO|المغرب
MONACO|موناكو
MOLDOVA|مولدوفا
MADAGASCAR|مدغشقر
MALDIVES|جزر المالديف
MEXICO|المكسيك
MARSHALL ISLANDS|جزر مارشال
NORTH MACEDONIA|مقدونيا الشمالية
MALI|مالي
MALTA|مالطا
MYANMAR|ميانمار
MONTENEGRO|الجبل الأسود
MONGOLIA|منغوليا
NORTHERN MARIANA ISLANDS|جزر ماريانا الشمالية
MOZAMBIQUE|موزمبيق
MAURITANIA|موريتانيا
MONTSERRAT|مونتسرات
MARTINIQUE|جزر المارتينيك
MAURITIUS|موريشيوس
MALAWI|ملاوي
MALAYSIA|ماليزيا
MAYOTTE|مايوت
NAMIBIA|ناميبيا
NEW CALEDONIA|كاليدونيا الجديدة
NIGER|النيجر
NORFOLK ISLAND|جزيرة نورفولك
NIGERIA|نيجيريا
NICARAGUA|نيكاراغوا
NIUE|نيوي
NETHERLANDS|هولندا
NORWAY|النرويج
NEPAL|نيبال
NAURU|ناورو
NEW ZEALAND|نيوزيلندا
OMAN|عمان
PAKISTAN|باكستان
PANAMA|بنما
PITCAIRN|جزر بيتكيرن
PERU|بيرو
PHILIPPINES|الفلبين
PALAU|بالاو
P.N.G|بابوا غينيا الجديدة
POLAND|بولندا
PUERTO RICO|بورتوريكو
KOREA, DEMOCRATIC PEOPLE'S REPUBLIC OF|كوريا الشمالية
PORTUGAL|البرتغال
PARAGUAY|باراغواي
PALESTINE, STATE OF|الأراضي الفلسطينية
FRENCH POLYNESIA|فرنسا
QATAR|قطر
RÉUNION|روينيون
ROMANIA|رومانيا
RUSSIAN|روسيا
RWANDA|رواندا
SAUDI ARABIA|السعودية
SUDAN|السودان
SENEGAL|السنغال
SINGAPORE|سنغافورة
SOUTH GEORGIA AND THE SOUTH SANDWICH ISLANDS|جورجيا الجنوبية وجزر ساندويتش الجنوبية
SAINT HELENA, ASCENSION AND TRISTAN DA CUNHA|سانت هيلينا
SVALBARD AND JAN MAYEN|سفالبارد وجان ماين
SOLOMON ISLANDS|جزر سليمان
SIERRA LEONE|سيراليون
EL SALVADOR|السلفادور
SAN MARINO|سان مارينو
SOMALIA|الصومال
SAINT PIERRE AND MIQUELON|سان بيير ومكويلون
SERBIA|صربيا
SOUTH SUDAN|جنوب السودان
SAO TOME AND PRINCIPE|ساو تومي وبرينسيبي
SURINAME|سورينام
SLOVAKIA|سلوفاكيا
SLOVENIA|سلوفينيا
SWEDEN|السويد
ESWATINI|إسواتيني
SINT MAARTEN (DUTCH PART)|سانت مارتن
SEYCHELLES|سيشل
SYRIAN ARAB REPUBLIC|سوريا
TURKS AND CAICOS ISLANDS|جزر توركس وكايكوس
CHAD|تشاد
TOGO|توغو
THAILAND|تايلاند
TAJIKISTAN|طاجيكستان
TOKELAU|توكيلاو
TURKMENISTAN|تركمانستان
TIMOR-LESTE|تيمور - ليشتي
TONGA|تونغا
TRINIDAD AND TOBAGO|ترينيداد وتوباغو
TUNISIA|تونس
TURKEY|تركيا
TUVALU|توفالو
TAIWAN|تايوان
TANZANIA|تنزانيا
UGANDA|أوغندا
UKRAINE|أوكرانيا
UNITED STATES MINOR OUTLYING ISLANDS|جزر الولايات المتحدة النائية
URUGUAY|أورغواي
UNITED STATES|الولايات المتحدة الأمريكية
UZBEKISTAN|أوزبكستان
HOLY SEE (VATICAN CITY STATE)|الفاتيكان
SAINT VINCENT AND THE GRENADINES|سانت فنسنت وجزر غرينادين
VENEZUELA|فنزويلا
VIRGIN ISLANDS, BRITISH|جزر فيرجن البريطانية
VIRGIN ISLANDS, U.S.|جزر فيرجن الأمريكية
VIET NAM|فيتنام
VANUATU|فانواتو
WALLIS AND FUTUNA|جزر والس وفوتونا
SAMOA|ساموا
YEMEN|اليمن
SOUTH AFRICA|جنوب إفريقيا
ZAMBIA|زامبيا
ZIMBABWE|زيمبابوي
WESTERN XIZANG|الصين
BANDA SEA|إندونيسيا
SOUTH SANDWICH ISLANDS REGION|المحيط الاطلسي
MOLUCCA SEA|المحيط الهادي
CELEBES SEA|المحيط الهادي
ALASKA|الولايات المتحدة الأمريكية
U.S.A|الولايات المتحدة الأمريكية
PACIFIC|المحيط الهادي
ATLANTIC|المحيط الاطلسي
MID-INDIAN|المحيط الهندي
JAVA SEA|إندونيسيا
N.Z|نيوزيلندا
TIMOR SEA|تيمور الشرقية
CALEFORNIA|الولايات المتحدة الأمريكية
XIZANG|الصين
BALI SEA|إندونيسيا
DRAKE PASSAGE|تشيلي
CALIF|الولايات المتحدة الأمريكية
SAVU SEA|إندونيسيا
HAWAII|الولايات المتحدة الأمريكية
JOSEF LAND|روسيا
ADEN|المحيط الهندي
KAMCHATKA|روسيا
INDIAN RIDGE|المحيط الهندي
AMERICA|الولايات المتحدة الأمريكية
RUSSIA|روسيا
UTAH|الولايات المتحدة الأمريكية
ZEMLYA|روسيا
SEVERNAYA|روسيا
TEXAS|الولايات المتحدة الأمريكية
SVALBARD|النرويج
CARLSBERG|جبال الهند
FLORES SEA|إندونيسيا
CENTRAL MEDITERRANEAN SEA|البحر الابيض المتوسط
EASTERN TENNESSEE|الولايات المتحدة الأمريكية
VIETNAM|فيتنام
EAST TIMOR REGION|تيمور الشرقية
REYKJANES RIDGE|المحيط الاطلسي
NORTHERN SUMATRA|إندونيسيا
BOOTHIA|شبه جزيرة بوثيا
IONIAN SEA|البحر الأيوني
TIMOR REGION|تيمور الشرقية
SOUTH OF AFRICA|جنوب أفريقيا
SYRIA|سوريا
RED SEA|البحر الاحمر
KANSAS|الولايات المتحدة الأمريكية
TIMOR|تيمور الشرقية
DEAD SEA|البحر الميت
BISMARCK SEA|بابوا غينيا الجديدة
AEGEAN SEA|بحر إيجة
KASHMIR-XINJIANG|الصين
NEVADA|الولايات المتحدة الأمريكية
SOUTHERN IDAHO|الولايات المتحدة الأمريكية
TYRRHENIAN SEA|البحر التيراني
OFF COAST OF OREGON|الولايات المتحدة الأمريكية
OWEN FRACTURE|المحيط الهندي
PYRENEES|جبال البرانس
KASHMIR|الهند
PERSIAN GULF|الخليج الفارسي
MEDITERRANEAN SEA|البحر الابيض المتوسط
ADRIATIC SEA|البحر الأدرياتيكي
NORTH SEA|بحر الشمال
SOUTHWEST OF AFRICA|جنوب أفريقيا
IS. ANGEL DE LA GUARDA, BC, MEX.|المكسيك
HONSHU|اليابان
VINCENT|البرتغال
BAY OF BENGAL|خليج البنغال
ARAFURA SEA|بحر آرافورا
CASPIAN SEA|بحر قزوين
CHAGOS ARCHIPELAGO|المحيط الهندي
MICRONESIA|ميكرونيزيا
GALAPAGOS|المحيط الهادي
SCOTIA SEA|بحر سكوشيا
NORWEGIAN SEA|النرويج
MARIAS|جزر مارياس
HAIDA GWAII|كندا
MONTANA|الولايات المتحدة الأمريكية
LOMONOSOV RIDGE|جبال لومونوسوف
BLACK SEA|البحر الأسود
ARCTIC OCEAN|المحيط المتجمد الشمالي
SULU SEA|بحر سولو
SEA OF OKHOTSK|روسيا
DAVIS STRAIT|كندا
CARIBBEAN SEA|البحر الكاريبي
WASHINGTON|الولايات المتحدة الأمريكية
OKLAHOMA|الولايات المتحدة الأمريكية
TRISTAN DA CUNHA REGION|المحيط الاطلسي
COLORADO|الولايات المتحدة الأمريكية
YELLOW SEA|المحيط الهادي
BAY OF CAMPECHE|المكسيك
BAFFIN BAY|كندا
TRINIDAD-TOBAGO|ترينيداد وتوباغو
SOCOTRA REGION|اليمن
HUDSON BAY|كندا
BARBUDA, LEEWARD ISL.|أنتيغوا وبربودا
CORAL SEA|أستراليا
TUAMOTU ARCHIPELAGO|المحيط الهادي
ARIZONA|الولايات المتحدة الأمريكية
LAOS|لاوس
TRINIDAD|ترينيداد وتوباغو
ARABIAN SEA|بحر العرب
MELVILLE|كندا
TANGANYIKA|بحيرة تنجانيقا
OREGON|الولايات المتحدة الأمريكية
WYOMING|ولاية وايومنغ
BEAUFORT SEA|الولايات المتحدة الأمريكية
BERING STRAIT|روسيا
LABRADOR SEA|كندا
LAPTEV SEA|روسيا
CAPE VERDE|المحيط الاطلسي
HORMUZ|مضيق هرمز
LACCADIVE SEA|بحر لاكاديفي
LAKE ERIE|الولايات المتحدة الأمريكية
CAROLINA|الولايات المتحدة الأمريكية
REUNION|المحيط الهندي
NUNAVUT|كندا
ANTARCTIC|أنتاركتيكا
MISSOURI|الولايات المتحدة الأمريكية
ST. LUCIA|البحر الكاريبي
TIERRA DEL FUEGO|الأرجنتين
NEBRASKA|الولايات المتحدة الأمريكية
BAHIA DE BANDERAS|المكسيك
PHILIPPINE|الفلبين
KOSOVO|صربيا
ST. MARTIN|جزيرة
KURIL ISLAND|جزيرة
ISLAND|جزيرة
ISLANDS|جزيرة
PAPUA NEW GUINEA|بابوا غينيا الجديدة
`;

export function normalizeLocation(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/&/g, ' AND ')
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const entries = RAW.split('\n')
  .map((line) => line.trim())
  .filter(Boolean)
  .map((line) => {
    const splitAt = line.indexOf('|');
    return [normalizeLocation(line.slice(0, splitAt)), line.slice(splitAt + 1).trim()] as const;
  })
  .filter(([key, value]) => key && value)
  .sort((a, b) => b[0].length - a[0].length);

export const LOCATION_MAPPING_COUNT = entries.length;

/** Returns a mapped country/area only on a complete word-phrase match. */
export function resolveLocation(region: string): string | null {
  const normalized = normalizeLocation(region);
  if (!normalized) return null;
  const padded = ` ${normalized} `;
  const match = entries.find(([key]) => padded.includes(` ${key} `));
  return match?.[1] ?? null;
}
