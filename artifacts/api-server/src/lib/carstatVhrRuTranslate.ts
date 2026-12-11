/**
 * Translate Russian / Korean VHR string leaves → English before normalize.
 * Carstat often ships RU labels (fuel, color, ownership, KR option packages)
 * and Korean inspection notes even when the report language is "en".
 * Structural JSON keys stay English.
 */

const CYRILLIC_RE = /[\u0400-\u04FF]/
const HANGUL_RE = /[\uAC00-\uD7A3]/

/** Longer Hangul phrases first — used-car inspection boilerplate + repair actions. */
const KO_PHRASE_MAP: Array<[string, string]> = [
  // Full common disclaimer (Carstat vehicle inspection conclusions.notes)
  [
    "비금속또는 탈부착 가능부품은 점검사항에서 제외되며 중고차특성상 부분판금도색부식은 있을수 있습니다",
    "Non-metal or detachable parts are excluded from inspection items; due to the nature of used cars, partial panel repair, paint, or corrosion may be present",
  ],
  [
    "비금속 또는 탈부착 가능부품은 점검사항에서 제외되며 중고차특성상 부분판금도색부식은 있을수 있습니다",
    "Non-metal or detachable parts are excluded from inspection items; due to the nature of used cars, partial panel repair, paint, or corrosion may be present",
  ],
  ["점검사항에서 제외되며", "are excluded from inspection items, and"],
  ["중고차특성상", "due to the nature of used cars,"],
  ["부분판금도색부식은 있을수 있습니다", "partial panel repair, paint, or corrosion may be present"],
  ["부분판금도색부식은 있을 수 있습니다", "partial panel repair, paint, or corrosion may be present"],
  ["탈부착 가능부품", "detachable parts"],
  ["탈부착가능부품", "detachable parts"],
  ["점검사항", "inspection items"],
  ["비금속", "Non-metal"],
  ["조수석휀다브라켓교환", "Passenger-side fender bracket replaced"],
  ["조수석 휀다 브라켓 교환", "Passenger-side fender bracket replaced"],
  ["운전석휀다브라켓교환", "Driver-side fender bracket replaced"],
  ["조수석휀다교환", "Passenger-side fender replaced"],
  ["운전석휀다교환", "Driver-side fender replaced"],
  ["앞범퍼교환", "Front bumper replaced"],
  ["뒷범퍼교환", "Rear bumper replaced"],
  ["본네트교환", "Bonnet replaced"],
  ["후드교환", "Hood replaced"],
  ["조수석휀다", "Passenger-side fender"],
  ["운전석휀다", "Driver-side fender"],
  ["휀다브라켓", "fender bracket"],
  ["브라켓교환", "bracket replaced"],
  ["판금도색", "panel repair and paint"],
  ["부분판금", "partial panel repair"],
  // Registry / ownership / usage (VHR source 5 + Encar / KOTSA)
  ["내차 피해 발생 후 보험 처리", "Insurance processing after damage to my car"],
  ["내차피해 발생 후 보험 처리", "Insurance processing after damage to my car"],
  ["내차 피해 발생후 보험 처리", "Insurance processing after damage to my car"],
  ["내차 피해", "Own vehicle damage"],
  ["내차피해", "Own vehicle damage"],
  ["자차 보험 미가입", "No car insurance"],
  ["자차보험 미가입", "No car insurance"],
  ["자차 보험미가입", "No car insurance"],
  ["보험 미가입", "No car insurance"],
  ["보험미가입", "No car insurance"],
  ["미가입 기간", "Uninsured period"],
  ["미가입기간", "Uninsured period"],
  ["미가입", "Uninsured"],
  ["자동차 검사 완료", "Car inspection completed"],
  ["자동차검사 완료", "Car inspection completed"],
  ["자동차 검사완료", "Car inspection completed"],
  ["자동차검사완료", "Car inspection completed"],
  ["검사 완료", "Inspection completed"],
  ["검사완료", "Inspection completed"],
  ["종합검사(경과)", "Comprehensive inspection (overdue)"],
  ["종합검사 (경과)", "Comprehensive inspection (overdue)"],
  ["종합 검사(경과)", "Comprehensive inspection (overdue)"],
  ["종합검사", "Comprehensive inspection"],
  ["종합 검사", "Comprehensive inspection"],
  ["정기검사", "Periodic inspection"],
  ["정기 검사", "Periodic inspection"],
  ["신차 출고(법인 명의)", "New car delivery (corporate name)"],
  ["신차 출고 (법인 명의)", "New car delivery (corporate name)"],
  ["신차출고(법인 명의)", "New car delivery (corporate name)"],
  ["신차 출고(법인 구매)", "New car delivery (corporate purchase)"],
  ["신차 출고 (법인 구매)", "New car delivery (corporate purchase)"],
  ["신차 출고가 정보", "New car delivery price information"],
  ["신차출고가 정보", "New car delivery price information"],
  ["신차 출고가", "New car delivery price"],
  ["신차 정가", "New car list price"],
  ["신차정가", "New car list price"],
  ["신차 출고", "New car delivery"],
  ["신차출고", "New car delivery"],
  ["법인 구매", "corporate purchase"],
  ["법인구매", "corporate purchase"],
  ["법인 명의", "corporate name"],
  ["법인명의", "corporate name"],
  ["주식회사", " Co., Ltd."],
  ["검사시 주행거리", "Driving distance during inspection"],
  ["검사시 Driving distance", "Driving distance during inspection"],
  ["검사시", "At inspection"],
  ["검사일자", "Inspection date"],
  ["검사 일자", "Inspection date"],
  ["검사구분", "Inspection category"],
  ["검사 구분", "Inspection category"],
  ["검사소", "Inspection station"],
  ["검사 소", "Inspection station"],
  ["변경시 주행거리", "Driving distance when changing"],
  ["변경시 Driving distance", "Driving distance when changing"],
  ["변경시", "At change"],
  ["변경일자", "Date of change"],
  ["변경 일자", "Date of change"],
  ["거래유형", "Transaction type"],
  ["거래 유형", "Transaction type"],
  ["당사자 거래이전", "Transfer of transactions between parties"],
  ["당사자거래이전", "Transfer of transactions between parties"],
  ["당사자 거래 이전", "Transfer of transactions between parties"],
  ["거래이전", "Transaction transfer"],
  ["거래 이전", "Transaction transfer"],
  ["정비업체 주소", "Maintenance shop address"],
  ["정비 업체 주소", "Maintenance shop address"],
  ["정비업체", "Maintenance shop"],
  ["정비 업체", "Maintenance shop"],
  ["정비/수리 이력", "Maintenance/repair history"],
  ["정비/수리이력", "Maintenance/repair history"],
  ["정비 / 수리 이력", "Maintenance/repair history"],
  ["정비/repaired 이력", "Maintenance/repair history"],
  ["정비 이력", "Maintenance history"],
  ["수리 이력", "Repair history"],
  ["총 수리비", "Total repair cost"],
  ["총수리비", "Total repair cost"],
  ["수리비", "Repair cost"],
  ["변경등록", "Change registration"],
  ["변경 등록", "Change registration"],
  ["주행거리", "Driving distance"],
  ["소유자 변경", "Owner change"],
  ["소유자변경", "Owner change"],
  ["최초 소유", "First owner"],
  ["최초소유", "First owner"],
  ["최초 등록일", "First registration date"],
  ["최초등록일", "First registration date"],
  ["최초 등록", "First registration"],
  ["최초등록", "First registration"],
  ["등록 변경", "Registration change"],
  ["등록변경", "Registration change"],
  ["번호 변경", "Plate change"],
  ["제작국가", "Production country"],
  ["제작 국가", "Production country"],
  ["제작일시", "Date of production"],
  ["제작 일시", "Date of production"],
  ["발생일자", "Date of occurrence"],
  ["발생 일자", "Date of occurrence"],
  ["처리유형", "Processing type"],
  ["처리 유형", "Processing type"],
  ["입고일자", "Intake date"],
  ["입고 일자", "Intake date"],
  ["완료일자", "Completion date"],
  ["완료 일자", "Completion date"],
  ["구매 시 주소", "Address at time of purchase"],
  ["구매시 주소", "Address at time of purchase"],
  ["최초 구매자", "First time buyer"],
  ["최초구매자", "First time buyer"],
  ["독일", "Germany"],
  ["정비", "Maintenance"],
  ["이력", "history"],
  ["경과", "overdue"],
  ["자가용", "Personal use"],
  ["영업용", "Commercial use"],
  ["관용", "Government use"],
  ["승용", "Passenger car"],
  ["승합", "Van"],
  ["화물", "Truck"],
  ["특수", "Special vehicle"],
  // Body types
  ["세단", "Sedan"],
  ["해치백", "Hatchback"],
  ["쿠페", "Coupe"],
  ["컨버터블", "Convertible"],
  ["왜건", "Wagon"],
  ["왜건형", "Wagon"],
  ["SUV", "SUV"],
  ["승용차", "Passenger car"],
  // Accident status (inspection marketing vs insurance claims)
  ["완전무사고", "No structural accidents (inspection)"],
  ["완전 무사고", "No structural accidents (inspection)"],
  ["무사고", "No structural accidents (inspection)"],
  // Colors
  ["일렉트릭 실버", "Electric Silver"],
  ["일렉트릭실버", "Electric Silver"],
  ["플래티넘 그라파이트", "Platinum Graphite"],
  ["오로라 화이트", "Aurora White"],
  ["폴라 화이트", "Polar White"],
  ["팬텀 블랙", "Phantom Black"],
  ["버니나", "Vanilla"],
  ["바닐라", "Vanilla"],
  ["메탈릭", "Metallic"],
  ["실버", "Silver"],
  ["화이트", "White"],
  ["블랙", "Black"],
  ["그레이", "Gray"],
  ["블루", "Blue"],
  ["레드", "Red"],
  ["베이지", "Beige"],
  ["브라운", "Brown"],
  ["그린", "Green"],
  ["골드", "Gold"],
  ["퍼플", "Purple"],
  ["오렌지", "Orange"],
  ["노란색", "Yellow"],
  ["노랑", "Yellow"],
  ["진주", "Pearl"],
  ["흰색", "White"],
  ["검정", "Black"],
  ["은색", "Silver"],
  ["회색", "Gray"],
  // Inspection conclusions.notes (Carstat mixed KO/EN dumps)
  ["문진표 작성 불가한 상황이라", "Questionnaire could not be completed, so"],
  ["문진표 작성 불가", "Questionnaire cannot be completed"],
  ["문진표", "Questionnaire"],
  ["고객님 의견 참조", "refer to customer comments"],
  ["고객님 의견", "Customer comments"],
  ["Black 박스 포함해서 판매 원하심", "wants to sell including the black box"],
  ["블랙 박스 포함해서 판매 원하심", "wants to sell including the black box"],
  ["블랙박스 포함해서 판매 원하심", "wants to sell including the black box"],
  ["박스 포함해서 판매 원하심", "wants to sell including the box"],
  ["포함해서 판매 원하심", "wants to sell including"],
  ["판매 원하심", "wants to sell"],
  ["블랙 박스", "black box"],
  ["블랙박스", "black box"],
  ["Black 박스", "black box"],
  ["평가사 기타 의견", "Appraiser other comments"],
  ["기타 의견 및 사진 참조", "See other comments and photos"],
  ["기타 의견", "Other comments"],
  ["사진 참조", "see photos"],
  ["필요 추가 안됨", "no additional items needed"],
  ["추가 안됨", "not added"],
  ["필요사항", "required items"],
  ["휠 스크래치", "Wheel scratches"],
  ["휠스크래치", "Wheel scratches"],
  ["스크래치", "scratch"],
  ["실린더 블록", "Cylinder block"],
  ["실린더블록", "Cylinder block"],
  ["엔진 오일", "engine oil"],
  ["엔진오일", "engine oil"],
  ["프런트 케이스", "front case"],
  ["프런트케이스", "front case"],
  ["프론트케이스 누유", "Front case leak"],
  ["프론트 케이스 누유", "Front case leak"],
  ["오일팬 누유", "Oil pan leak"],
  ["엔진 블록 누유", "Engine block leak"],
  ["엔진블록 누유", "Engine block leak"],
  ["스티어링 라인 누유", "Steering line leak"],
  ["스티어링라인 누유", "Steering line leak"],
  ["흡기라인 누유", "Intake line leak"],
  ["흡기 라인 누유", "Intake line leak"],
  ["차체 하부", "Underbody"],
  ["차체하부", "Underbody"],
  ["전면 유리", "Windshield"],
  ["전면유리", "Windshield"],
  ["스톤칩", "stone chip"],
  ["쿼터 패널", "quarter panel"],
  ["쿼터패널", "quarter panel"],
  ["가니쉬류", "Garnish/trim"],
  ["가니쉬", "Garnish"],
  ["변속시 충격", "Shock when shifting"],
  ["변속 시 충격", "Shock when shifting"],
  ["변속시", "When shifting"],
  ["경고 메시지", "warning message"],
  ["경고메시지", "warning message"],
  ["차 키", "Car key"],
  ["차키", "Car key"],
  ["배터리", "battery"],
  ["손잡이", "handle"],
  ["머플러", "muffler"],
  ["오염", "contamination"],
  ["흠집", "scratch"],
  ["외판", "Exterior panels"],
  ["타이어", "Tires"],
  ["개 휠", " wheels"],
  ["개휠", " wheels"],
  ["모두", "all"],
  ["부품", "Parts"],
  ["작동", "Operation"],
  ["누유", "leak"],
  ["오일팬", "oil pan"],
  ["녹", "rust"],
  ["앞Door", "Front door"],
  ["뒤Door", "Rear door"],
  ["앞 도어", "Front door"],
  ["뒤 도어", "Rear door"],
  ["앞도어", "Front door"],
  ["뒤도어", "Rear door"],
  ["조수석", "Passenger-side"],
  ["운전석", "Driver-side"],
  ["앞범퍼", "Front bumper"],
  ["뒷범퍼", "Rear bumper"],
  ["본네트", "Bonnet"],
  ["트렁크", "Trunk"],
  ["도어", "door"],
  ["휀다", "Fender"],
  ["펜더", "Fender"],
  ["브라켓", "bracket"],
  ["교환", "replaced"],
  ["교체", "replaced"],
  ["수리", "repaired"],
  ["도색", "painted"],
  ["판금", "panel repair"],
  ["용접", "welded"],
  ["부식", "corrosion"],
  ["양호", "Good"],
  ["없음", "None"],
  ["있음", "Present"],
  ["불량", "Poor"],
  ["정상", "Normal"],
  ["이상", "Issue"],
  ["필요", "required"],
  ["앞 ", "Front "],
  ["뒤 ", "Rear "],
  [" 판", " panels"],
  ["판 ", "panels "],
];

/** Longer phrases first — exact (case-insensitive) replacements. */
const PHRASE_MAP: Array<[string, string]> = [
  // Fuels / drivetrain
  ["неэтилированный бензин", "Unleaded gasoline"],
  ["этилированный бензин", "Leaded gasoline"],
  ["дизельное топливо", "Diesel"],
  ["электричество", "Electric"],
  ["гибридный", "Hybrid"],
  ["газ / бензин", "LPG / Gasoline"],
  ["бензин", "Gasoline"],
  ["дизель", "Diesel"],
  ["гибрид", "Hybrid"],
  ["электро", "Electric"],

  // Ownership / registry
  ["первичная регистрация", "Initial registration"],
  ["первоначальная регистрация", "Initial registration"],
  ["смена владельца", "Change of Owner"],
  ["изменение владельца", "Change of Owner"],
  ["прекращение предоставления информации", "Termination of information provision"],
  ["прекращение информирования", "Termination of information provision"],
  ["экспортная декларация", "Export declaration"],
  ["частное легковое", "Private passenger car"],
  ["легковой частный", "Private passenger car"],
  ["легковой автомобиль", "Passenger car"],
  ["коммерческое использование", "Commercial use"],
  ["служебный", "Government / official"],
  ["прокат / аренда", "Rental"],
  ["аренда", "Rental"],
  ["страховая компания", "Car insurance company"],
  ["компания автострахования", "Car insurance company"],
  ["страховщик", "Insurer"],
  ["полная гибель", "Total loss"],
  ["угон", "Theft"],
  ["затопление", "Flood"],
  ["потоп", "Flood"],
  ["без страхового периода", "Uninsured period"],
  ["период без страховки", "Uninsured period"],
  ["собственный ущерб", "Own damage"],
  ["ущерб третьих лиц", "Third-party damage"],

  // Body / damage parts
  ["4-дверный седан", "4-door sedan"],
  ["5-дверный хэтчбек", "5-door hatchback"],
  ["5-дверный универсал", "5-door wagon"],
  ["дверный седан", "door sedan"],
  ["седан", "Sedan"],
  ["хэтчбек", "Hatchback"],
  ["универсал", "Wagon"],
  ["кроссовер", "Crossover"],
  ["внедорожник", "SUV"],
  ["замена", "replacement"],
  ["окраска", "painting"],
  ["покраска", "painting"],
  ["ремонт", "repair"],
  ["рихтовка", "sheet metal"],
  ["съемный", "removable"],
  ["съемная", "removable"],
  ["разборка", "detachable"],
  ["передний бампер", "Front bumper"],
  ["задний бампер", "Rear bumper"],
  ["передняя дверь", "Front door"],
  ["задняя дверь", "Rear door"],
  ["капот", "Bonnet"],
  ["крышка багажника", "Trunk lid"],
  ["привод багажника", "trunk drive"],
  ["крыло", "Fender"],
  ["переднее крыло", "Front fender"],
  ["заднее крыло", "Rear fender"],
  ["радиаторная решетка", "Radiator grille"],
  ["фара", "Headlamp"],
  ["задний фонарь", "Rear combination lamp"],

  // Colors
  ["белый", "White"],
  ["чёрный", "Black"],
  ["черный", "Black"],
  ["серебристый", "Silver"],
  ["серый", "Gray"],
  ["синий", "Blue"],
  ["красный", "Red"],
  ["зелёный", "Green"],
  ["зеленый", "Green"],
  ["коричневый", "Brown"],
  ["бежевый", "Beige"],
  ["жёлтый", "Yellow"],
  ["желтый", "Yellow"],
  ["оранжевый", "Orange"],
  ["фиолетовый", "Purple"],
  ["золотой", "Gold"],

  // Option packages / equipment (Carstat KR→RU dumps)
  ["не подтверждено", "unconfirmed"],
  ["неподтверждено", "unconfirmed"],
  ["сиденья из искусственной кожи (включая отделку центральной части дверей из искусственной кожи)", "Artificial leather seats (including artificial leather door center trim)"],
  ["сиденья из искусственной кожи", "Artificial leather seats"],
  ["отделку центральной части дверей из искусственной кожи", "artificial leather door center trim"],
  ["искусственной кожи", "artificial leather"],
  ["пакет display audio", "Display Audio package"],
  ["дисплей аудиосистемы", "audio display"],
  ["дюймовый дисплей", "inch display"],
  ["дюймовая навигация", "inch navigation"],
  ["дюймовый", "inch"],
  ["задний монитор (с подключением к рулевому колесу)", "Rear monitor (steering-wheel connection)"],
  ["задний монитор", "Rear monitor"],
  ["подключением к рулевому колесу", "steering-wheel connection"],
  ["система обнаружения слепых зон (bsd)", "Blind-spot detection system (BSD)"],
  ["система обнаружения слепых зон", "Blind-spot detection system"],
  ["обнаружения слепых зон", "blind-spot detection"],
  ["смарт-ключ", "Smart key"],
  ["пакет hyundai smartsense i", "Hyundai SmartSense I package"],
  ["hyundai smartsense i", "Hyundai SmartSense I"],
  ["система предотвращения фронтальных столкновений (автомобиль)", "Forward collision-avoidance system (vehicle)"],
  ["система предотвращения фронтальных столкновений", "Forward collision-avoidance system"],
  ["предотвращения фронтальных столкновений", "forward collision avoidance"],
  ["система удержания полосы движения", "Lane-keeping system"],
  ["удержания полосы движения", "lane keeping"],
  ["система предупреждения о невнимательности водителя", "Driver attention warning system"],
  ["предупреждения о невнимательности водителя", "driver attention warning"],
  ["навигационный пакет i", "Navigation package I"],
  ["навигационный пакет", "Navigation package"],
  ["навигация (включая подключение телефона)", "navigation (including phone connectivity)"],
  ["подключение телефона", "phone connectivity"],
  ["двухзонный полностью автоматический кондиционер (включая режим очистки воздуха", "Dual-zone fully automatic air conditioning (including air-cleaning mode"],
  ["двухзонный полностью автоматический кондиционер", "Dual-zone fully automatic air conditioning"],
  ["режим очистки воздуха", "air-cleaning mode"],
  ["автоматическое размораживание", "Automatic defrost"],
  ["ионизатор кластера", "cluster ionizer"],
  ["система hi-pass", "Hi-Pass system"],
  ["зеркало заднего вида ecm", "ECM rearview mirror"],
  ["зеркало заднего вида", "Rearview mirror"],
  ["электрический привод багажника", "Power liftgate"],
  ["электропривод багажника", "Power liftgate"],
  ["привод багажника", "trunk drive"],
  ["навигация", "Navigation"],
  ["пакет", "package"],
  ["система", "system"],
  ["сиденья", "Seats"],
  ["ключ", "key"],
];

const WORD_MAP: Record<string, string> = Object.fromEntries(
  PHRASE_MAP.filter(([src]) => !src.includes(" ")).map(([src, dst]) => [src, dst]),
);

export function containsCyrillic(text: string): boolean {
  return CYRILLIC_RE.test(text);
}

export function containsHangul(text: string): boolean {
  return HANGUL_RE.test(text);
}

/** True if any string leaf in the payload still has Cyrillic. */
export function payloadContainsCyrillic(value: unknown, depth = 0): boolean {
  if (depth > 40) return false;
  if (typeof value === "string") return containsCyrillic(value);
  if (Array.isArray(value)) return value.some((v) => payloadContainsCyrillic(v, depth + 1));
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>).some((v) =>
      payloadContainsCyrillic(v, depth + 1),
    );
  }
  return false;
}

/** True if any string leaf in the payload still has Hangul. */
export function payloadContainsHangul(value: unknown, depth = 0): boolean {
  if (depth > 40) return false;
  if (typeof value === "string") return containsHangul(value);
  if (Array.isArray(value)) return value.some((v) => payloadContainsHangul(v, depth + 1));
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>).some((v) =>
      payloadContainsHangul(v, depth + 1),
    );
  }
  return false;
}

function translatePhraseExact(lower: string): string | null {
  for (const [src, dst] of PHRASE_MAP) {
    if (lower === src) return dst;
  }
  return null;
}

/** Translate a single RU (or mixed) string. Leaves non-Cyrillic text unchanged. */
export function translateRuToEn(text: string): string {
  if (!text || !containsCyrillic(text)) return text;

  // Fix glued Latin+Cyrillic tokens from Carstat ("Electricпривод")
  let trimmed = text.trim().replace(/([A-Za-z])([\u0400-\u04FF])/g, "$1 $2");

  const exact = translatePhraseExact(trimmed.toLowerCase());
  if (exact) return exact;

  // Multi-word / sentence: replace known phrases longest-first, then leftover words.
  let out = trimmed;
  const sorted = [...PHRASE_MAP].sort((a, b) => b[0].length - a[0].length);
  for (const [src, dst] of sorted) {
    const re = new RegExp(src.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    out = out.replace(re, dst);
  }

  if (!containsCyrillic(out)) return cleanupTranslated(out);

  // Token pass for remaining Cyrillic words
  out = out.replace(/[\u0400-\u04FFЁё]+/g, (word) => {
    const mapped = WORD_MAP[word.toLowerCase()];
    if (mapped) return mapped;
    return word;
  });

  return cleanupTranslated(out);
}

/** Translate a single KO (or mixed) inspection/note string. Leaves non-Hangul text unchanged. */
export function translateKoToEn(text: string): string {
  if (!text || !containsHangul(text)) return text;

  let out = text.trim();
  // Carstat often glues the finding onto the disclaimer with no space/period.
  out = out.replace(/습니다\./g, "습니다. ").replace(/습니다([가-힣])/g, "습니다. $1");
  // "2판" / "2 판" panel counts in inspection summaries
  out = out.replace(/(\d)\s*판/g, "$1 panels");

  const sorted = [...KO_PHRASE_MAP].sort((a, b) => b[0].length - a[0].length);
  for (const [src, dst] of sorted) {
    const re = new RegExp(src.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g");
    out = out.replace(re, dst);
  }

  return cleanupInspectionEnglish(cleanupTranslated(out));
}

/**
 * Format Carstat inspection `conclusions.notes` for the report extras row.
 * Runs KO→EN + RU→EN, then cleans mixed English glue from partial provider translations.
 */
export function formatInspectionConclusionNotes(notes: string): string {
  if (!notes?.trim()) return notes;
  let out = translateKoToEn(translateRuToEn(notes.trim()));
  // Phrases with no Hangul left still need glue cleanup (provider mixed EN).
  out = cleanupInspectionEnglish(out);
  return out;
}

/** English glue / partial-translation cleanup for inspection notes. */
function cleanupInspectionEnglish(text: string): string {
  return cleanupTranslated(text)
    .replace(/\.\s*\./g, ".")
    // Provider often glues English "None" onto Hangul labels ("…정보None").
    .replace(/([A-Za-z)])None\b/g, "$1 None")
    // "Change registrationFebruary 2020"
    .replace(
      /(registration|delivery|inspection|completed|history|purchase|period)([A-Z])/g,
      "$1 $2",
    )
    // "Maintenancerepaired" / "repairedrequired" from stacked KO→EN tokens
    .replace(/\bMaintenancerepaired\b/gi, "Maintenance/repair")
    .replace(/\brepaired\s*required\b/gi, "needs repair")
    .replace(/\b(\d)\s*panels\s+needs\s+repair\b/gi, "$1 panels need repair")
    .replace(/\b(\d)\s*panels\b/gi, "$1 panels")
    .replace(/\b(\d)panels\b/gi, "$1 panels")
    .replace(/\bShock when shifting\s+Present\b/gi, "Shock when shifting: Present")
    .replace(/\bUnderbody rust\s+Present\b/gi, "Underbody rust: Present")
    // Glued "앞Door" / "FrontDoor" style tokens
    .replace(/\b(Front|Rear|Left|Right)Door\b/g, "$1 door")
    .replace(/\b앞Door\b/g, "Front door")
    .replace(/\b뒤Door\b/g, "Rear door")
    // "leak Present :" → "Leak present:"
    .replace(/\bleak\s+Present\s*:/gi, "Leak present:")
    .replace(/\bPresent\b/g, "Present")
    // "Cylinder block engine oil leak front case engine oil leak oil pan…" → list
    .replace(
      /\bleak\s+(?=(?:cylinder block|front case|oil pan|engine block)\b)/gi,
      "leak · ",
    )
    .replace(/\b(cylinder block|front case|oil pan|engine block)\b/gi, (m) =>
      m.replace(/\b\w/g, (c) => c.toUpperCase()),
    )
    // Drop trailing status crumbs that duplicate overall_result
    .replace(/\s*[·•]\s*None\s*[—–-]\s*Issue\s*$/i, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function cleanupTranslated(text: string): string {
  return text
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([),])/g, "$1")
    .replace(/\(\s+/g, "(")
    .trim();
}

export function translateVhrJsonRuToEn<T>(payload: T): T {
  return walk(payload) as T;
}

export function translateVhrJsonKoToEn<T>(payload: T): T {
  return walkKo(payload) as T;
}

/** Taxonomy / body-map keys like `fender_rear_passenger` (not free-text). */
export function isInspectionTaxonomyKey(raw: string): boolean {
  return /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/i.test(raw.trim());
}

/**
 * Expand snake_case inspection part keys to readable names.
 * Korea LHD: driver → left, passenger → right.
 * `fender_rear_passenger` → `Rear Right Fender`
 */
export function humanizeInspectionPartKey(raw: string): string {
  let s = raw
    .replace(/_/g, " ")
    .replace(/[./|·-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (!s) return "";

  s = s
    .replace(/\bdriver(?:\s*side)?\b/g, "left")
    .replace(/\bpassenger(?:\s*side)?\b/g, "right");

  s = s.replace(
    /\b(fender|door|bumper|sill|quarter|wing)\s+(front|rear)\s+(left|right|l|r)\b/g,
    (_, panel: string, long: string, side: string) => {
      const sideWord = side === "l" ? "left" : side === "r" ? "right" : side;
      return `${long} ${sideWord} ${panel}`;
    },
  );
  s = s.replace(
    /\b(fender|door|bumper|sill|quarter|wing)\s+(front|rear)\b/g,
    "$2 $1",
  );
  s = s
    .replace(/\b(front|rear)\s+(fender|door|bumper|sill|quarter|wing)\s+r\b/g, "$1 $2 right")
    .replace(/\b(front|rear)\s+(fender|door|bumper|sill|quarter|wing)\s+l\b/g, "$1 $2 left")
    .replace(/\b(fender|door|bumper|sill|quarter|wing)\s+r\b/g, "$1 right")
    .replace(/\b(fender|door|bumper|sill|quarter|wing)\s+l\b/g, "$1 left");
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Drop cached `marker_*` extras that only echo taxonomy keys, and humanize
 * any remaining snake_case part keys in vehicleExtras values.
 * Runs even when the report has no Hangul/Cyrillic left.
 */
export function scrubInspectionVehicleExtras<T extends Record<string, unknown>>(data: T): T {
  const extras = data.vehicleExtras;
  if (!Array.isArray(extras)) return data;
  const next: unknown[] = [];
  for (const entry of extras) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const row = entry as Record<string, unknown>;
    const key = typeof row.key === "string" ? row.key : "";
    const label = typeof row.label === "string" ? row.label : "";
    const value = typeof row.value === "string" ? row.value.trim() : row.value;
    if (typeof value === "string" && isInspectionTaxonomyKey(value)) {
      // Redundant with kr_parts_* — never show "Rear Right Fender Marker → fender_rear_passenger".
      if (/^marker_/i.test(key) || /\bmarker\b/i.test(label)) continue;
      next.push({ ...row, value: humanizeInspectionPartKey(value) });
      continue;
    }
    next.push(row);
  }
  return { ...data, vehicleExtras: next };
}

/**
 * Last-mile pass for already-normalized reports (DB cache / local Carstat).
 * Translates human-facing string leaves; skips URLs and pure codes.
 * Always scrubs taxonomy marker extras (ASCII snake_case survives Hangul-only passes).
 */
export function translateNormalizedReportRuToEn<T extends Record<string, unknown>>(data: T): T {
  let out: Record<string, unknown> = data;
  if (payloadContainsCyrillic(data) || payloadContainsHangul(data)) {
    out = walkNormalized(data) as Record<string, unknown>;
  }
  return scrubInspectionVehicleExtras(out) as T;
}

function walk(value: unknown): unknown {
  if (typeof value === "string") return translateRuToEn(value);
  if (Array.isArray(value)) return value.map(walk);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = walk(v);
    }
    return out;
  }
  return value;
}

function walkKo(value: unknown): unknown {
  if (typeof value === "string") return translateKoToEn(value);
  if (Array.isArray(value)) return value.map(walkKo);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = walkKo(v);
    }
    return out;
  }
  return value;
}

function walkNormalized(value: unknown, keyHint = ""): unknown {
  if (typeof value === "string") {
    if (/^https?:\/\//i.test(value)) return value;
    let out = value;
    // Full inspection cleanup (KO/RU + leak list glue) when non-English script remains.
    if (containsCyrillic(out) || containsHangul(out)) {
      out = formatInspectionConclusionNotes(out);
    }
    return out;
  }
  if (Array.isArray(value)) return value.map((v) => walkNormalized(v, keyHint));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      // Keep raw provider blobs / CDN URLs untouched structurally.
      if (
        k === "vhrReports"
        || k === "vhrReport"
        || k === "photos"
        || k === "photosHd"
        || k === "otherMedia"
        || k === "photoAlternates"
        || k === "photos360Exterior"
        || k === "photos360Interior"
      ) {
        out[k] = v;
        continue;
      }
      out[k] = walkNormalized(v, k);
    }
    return out;
  }
  return value;
}
