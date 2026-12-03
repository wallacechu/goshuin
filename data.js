// 日本御朱印地圖靜態資料設定

export const PREFECTURES = [
  "北海道", "青森県", "岩手県", "宮城県", "秋田県", "山形県", "福島県",
  "茨城県", "栃木県", "群馬県", "埼玉県", "千葉県", "東京都", "神奈川県",
  "新潟県", "富山県", "石川県", "福井県", "山梨県", "長野県", "岐阜県",
  "静岡県", "愛知県", "三重県", "滋賀県", "京都府", "大阪府", "兵庫県",
  "奈良県", "和歌山県", "鳥取県", "島根県", "岡山県", "広島県", "山口県",
  "徳島県", "香川県", "愛媛県", "高知県", "福岡県", "佐賀県", "長崎県",
  "熊本県", "大分県", "宮崎県", "鹿児島県", "沖縄県"
];

// 都道府縣所屬的大區（地圖地區篩選、成就「地域制霸」用；沒列到的都算九州・沖繩）
export const PREF_REGIONS = {
  "北海道・東北": ["北海道", "青森県", "岩手県", "宮城県", "秋田県", "山形県", "福島県"],
  "關東": ["茨城県", "栃木県", "群馬県", "埼玉県", "千葉県", "東京都", "神奈川県"],
  "中部": ["新潟県", "富山県", "石川県", "福井県", "山梨県", "長野県", "岐阜県", "静岡県", "愛知県"],
  "關西": ["三重県", "滋賀県", "京都府", "大阪府", "兵庫県", "奈良県", "和歌山県"],
  "中國・四國": ["鳥取県", "島根県", "岡山県", "広島県", "山口県", "徳島県", "香川県", "愛媛県", "高知県"]
};

// Google 地址或名稱裡沒有完整縣名時，用這些關鍵字（城市、景點、英文）判斷縣名；由上往下比對，先找到的為準
export const PREFECTURE_ALIASES = [
  ["愛知", "愛知県"], ["aichi", "愛知県"], ["名古屋", "愛知県"], ["nagoya", "愛知県"], ["犬山", "愛知県"],
  ["京都", "京都府"], ["kyoto", "京都府"],
  ["大阪", "大阪府"], ["osaka", "大阪府"],
  ["北海道", "北海道"], ["hokkaido", "北海道"], ["札幌", "北海道"], ["sapporo", "北海道"],
  ["神奈川", "神奈川県"], ["kanagawa", "神奈川県"], ["橫濱", "神奈川県"], ["横浜", "神奈川県"], ["鎌倉", "神奈川県"],
  ["千葉", "千葉県"], ["chiba", "千葉県"], ["成田", "千葉県"],
  ["埼玉", "埼玉県"], ["saitama", "埼玉県"], ["川越", "埼玉県"],
  ["兵庫", "兵庫県"], ["hyogo", "兵庫県"], ["神戶", "兵庫県"], ["神戸", "兵庫県"], ["姬路", "兵庫県"],
  ["福岡", "福岡県"], ["fukuoka", "福岡県"], ["博多", "福岡県"], ["太宰府", "福岡県"],
  ["奈良", "奈良県"], ["nara", "奈良県"],
  ["三重", "三重県"], ["mie", "三重県"], ["伊勢", "三重県"], ["ise", "三重県"],
  ["靜岡", "静岡県"], ["静岡", "静岡県"], ["shizuoka", "静岡県"], ["熱海", "静岡県"], ["伊豆", "静岡県"],
  ["廣島", "広島県"], ["広島", "広島県"], ["hiroshima", "広島県"], ["宮島", "広島県"],
  ["宮城", "宮城県"], ["miyagi", "宮城県"], ["仙台", "宮城県"],
  ["長野", "長野県"], ["nagano", "長野県"], ["松本", "長野県"], ["輕井澤", "長野県"],
  ["岐阜", "岐阜県"], ["gifu", "岐阜県"], ["高山", "岐阜県"],
  ["石川", "石川県"], ["ishikawa", "石川県"], ["金澤", "石川県"], ["金沢", "石川県"],
  ["富山", "富山県"], ["toyama", "富山県"],
  ["福井", "福井県"], ["fukui", "福井県"],
  ["山梨", "山梨県"], ["yamanashi", "山梨県"], ["富士吉田", "山梨県"],
  ["新潟", "新潟県"], ["niigata", "新潟県"],
  ["栃木", "栃木県"], ["tochigi", "栃木県"], ["日光", "栃木県"],
  ["茨城", "茨城県"], ["ibaraki", "茨城県"], ["水戶", "茨城県"],
  ["群馬", "群馬県"], ["gunma", "群馬県"],
  ["鹿兒島", "鹿児島県"], ["鹿児島", "鹿児島県"], ["kagoshima", "鹿児島県"],
  ["熊本", "熊本県"], ["kumamoto", "熊本県"],
  ["大分", "大分県"], ["oita", "大分県"], ["別府", "大分県"], ["由布", "大分県"],
  ["長崎", "長崎県"], ["nagasaki", "長崎県"],
  ["宮崎", "宮崎県"], ["miyazaki", "宮崎県"], ["高千穗", "宮崎県"],
  ["佐賀", "佐賀県"], ["saga", "佐賀県"],
  ["沖繩", "沖縄県"], ["沖縄", "沖縄県"], ["okinawa", "沖縄県"], ["那霸", "沖縄県"],
  ["香川", "香川県"], ["kagawa", "香川県"], ["高松", "香川県"],
  ["愛媛", "愛媛県"], ["ehime", "愛媛県"], ["松山", "愛媛県"],
  ["德島", "徳島県"], ["徳島", "徳島県"], ["tokushima", "徳島県"],
  ["高知", "高知県"], ["kochi", "高知県"],
  ["岡山", "岡山県"], ["okayama", "岡山県"], ["倉敷", "岡山県"],
  ["島根", "島根県"], ["shimane", "島根県"], ["出雲", "島根県"],
  ["鳥取", "鳥取県"], ["tottori", "鳥取県"],
  ["山口", "山口県"], ["yamaguchi", "山口県"], ["下關", "山口県"],
  ["和歌山", "和歌山県"], ["wakayama", "和歌山県"], ["熊野", "和歌山県"],
  ["滋賀", "滋賀県"], ["shiga", "滋賀県"], ["大津", "滋賀県"],
  ["青森", "青森県"], ["aomori", "青森県"],
  ["岩手", "岩手県"], ["iwate", "岩手県"], ["盛岡", "岩手県"],
  ["山形", "山形県"], ["yamagata", "山形県"],
  ["秋田", "秋田県"], ["akita", "秋田県"],
  ["福島", "福島県"], ["fukushima", "福島県"],
  ["東京", "東京都"], ["tokyo", "東京都"]
];

export const PRESET_SHRINES = [
  { name: "北海道神宮", kind: "神宮", pref: "北海道", region: "北海道・東北", lat: 43.0544, lng: 141.3078, address: "北海道札幌市中央區宮之丘474", info: "北海道總鎮守，座落於圓山公園旁森林中，以櫻花與六花亭判官餅聞名。" },
  { name: "函館八幡宮", kind: "神社", pref: "北海道", region: "北海道・東北", lat: 41.7623, lng: 140.7133, address: "北海道函館市元町12-14", info: "位於函館山麓，歷史悠久，以四季花卉與函館港景致為特色。" },
  { name: "岩木山神社", kind: "神社", pref: "青森県", region: "北海道・東北", lat: 40.6256, lng: 140.3358, address: "青森縣弘前市百澤字寺澤27", info: "素有「津輕日光」之稱，華麗彩繪本殿與樓門具重要文化財價值。" },
  { name: "恐山菩提寺", kind: "寺廟", pref: "青森県", region: "北海道・東北", lat: 41.3208, lng: 141.0846, address: "青森縣陸奧市田名部字宇曾利山3-2", info: "日本三大靈場之一，火山地貌與宇曾利湖交織出獨特的靈性氛圍。" },
  { name: "中尊寺", kind: "寺廟", pref: "岩手県", region: "北海道・東北", lat: 39.0016, lng: 141.1001, address: "岩手縣西磐井郡平泉町平泉衣關202", info: "奧州藤原氏建立的天台宗東北大本山，以國寶金色堂享譽世界。" },
  { name: "毛越寺", kind: "寺廟", pref: "岩手県", region: "北海道・東北", lat: 38.9937, lng: 141.1165, address: "岩手縣西磐井郡平泉町大澤58", info: "平泉世界文化遺產之一，保留平安時代淨土庭園與曲水之宴遺址。" },
  { name: "鹽竈神社", kind: "神社", pref: "宮城県", region: "北海道・東北", lat: 38.3189, lng: 141.0124, address: "宮城縣鹽竈市一森山1-1", info: "陸奧國一之宮，守護航海安全與安產，境內擁有天然紀念物鹽竈櫻。" },
  { name: "瑞巖寺", kind: "寺廟", pref: "宮城県", region: "北海道・東北", lat: 38.3736, lng: 141.0642, address: "宮城縣宮城郡松島町松島字町內91", info: "松島代表禪寺，由伊達政宗重修，本堂與庫裡皆為國寶建築。" },
  { name: "山寺（立石寺）", kind: "寺廟", pref: "山形県", region: "北海道・東北", lat: 38.3132, lng: 140.4368, address: "山形縣山形市山寺4456-1", info: "建於奇岩絕壁上的天台宗名剎，松尾芭蕉曾在此寫下名句，登高可俯瞰山谷。" },
  { name: "明治神宮", kind: "神宮", pref: "東京都", region: "關東", lat: 35.6764, lng: 139.6993, address: "東京都澀谷區代代木神園町1-1", info: "供奉明治天皇與昭憲皇太后，都市中心擁有約 70 公頃常綠樹林的靜謐聖域。" },
  { name: "淺草寺", kind: "寺廟", pref: "東京都", region: "關東", lat: 35.7148, lng: 139.7967, address: "東京都台東區淺草2-3-1", info: "東京都內最古老的寺院，以雷門大燈籠、仲見世通與觀音信仰聞名。" },
  { name: "神田明神", kind: "神社", pref: "東京都", region: "關東", lat: 35.7020, lng: 139.7679, address: "東京都千代田區外神田2-16-2", info: "江戶總鎮守，祈求生意興隆與良緣，近年亦深受科技與動漫參拜者喜愛。" },
  { name: "東京大神宮", kind: "神社", pref: "東京都", region: "關東", lat: 35.7003, lng: 139.7471, address: "東京都千代田區富士見2-4-1", info: "可遙拜伊勢神宮天照皇大神與豐受大神，以結緣御守與神前婚禮聞名。" },
  { name: "日枝神社", kind: "神社", pref: "東京都", region: "關東", lat: 35.6746, lng: 139.7397, address: "東京都千代田區永田町2-10-5", info: "坐落於赤坂山丘上，以神猿使者與連綿鳥居參道著稱，是山王祭舞台。" },
  { name: "靖國神社", kind: "神社", pref: "東京都", region: "關東", lat: 35.6941, lng: 139.7436, address: "東京都千代田區九段北3-1-1", info: "位於九段下，擁有大型鳥居與四季景觀，境內設有遊就館。" },
  { name: "增上寺", kind: "寺廟", pref: "東京都", region: "關東", lat: 35.6574, lng: 139.7484, address: "東京都芝公園4-7-35", info: "淨土宗鎮西派七大本山之一，與德川家康淵源深厚，可遠眺東京鐵塔。" },
  { name: "豪德寺", kind: "寺廟", pref: "東京都", region: "關東", lat: 35.6490, lng: 139.6476, address: "東京都世田谷區豪德寺2-24-7", info: "招財貓傳說發源地之一，招福殿旁排列著大量白色招財貓奉納景象。" },
  { name: "深大寺", kind: "寺廟", pref: "東京都", region: "關東", lat: 35.6673, lng: 139.5482, address: "東京都調布市深大寺元町5-15-1", info: "東京都內僅次於淺草寺的古剎，周圍湧泉豐沛並以深大寺蕎麥麵聞名。" },
  { name: "根津神社", kind: "神社", pref: "東京都", region: "關東", lat: 35.7202, lng: 139.7608, address: "東京都文京區根津1-28-9", info: "東京十社之一，權現造社殿為重要文化財，春季杜鵑花祭與千本鳥居聞名。" },
  { name: "芝大神宮", kind: "神社", pref: "東京都", region: "關東", lat: 35.6576, lng: 139.7534, address: "東京都港區芝大門1-12-7", info: "東京十社之一，有「關東的伊勢」之稱，九月的生薑祭（だらだら祭）別具特色。" },
  { name: "赤坂冰川神社", kind: "神社", pref: "東京都", region: "關東", lat: 35.6699, lng: 139.7365, address: "東京都港區赤坂6-10-12", info: "東京十社之一，江戶幕府第八代將軍德川吉宗建造的社殿保存至今，以結緣祈願聞名。" },
  { name: "白山神社", kind: "神社", pref: "東京都", region: "關東", lat: 35.7216, lng: 139.7513, address: "東京都文京區白山5-31-26", info: "東京十社之一，境內與周邊種植大量繡球花，六月的文京繡球花祭人潮眾多。" },
  { name: "王子神社", kind: "神社", pref: "東京都", region: "關東", lat: 35.7547, lng: 139.7365, address: "東京都北區王子本町1-1-12", info: "東京十社之一，江戶時代起即為王子地區總鎮守，境內大銀杏樹齡約六百年。" },
  { name: "品川神社", kind: "神社", pref: "東京都", region: "關東", lat: 35.6197, lng: 139.7426, address: "東京都品川區北品川3-7-15", info: "東京十社之一，境內有富士塚可登頂參拜，並供奉東海七福神的大黑天。" },
  { name: "富岡八幡宮", kind: "神社", pref: "東京都", region: "關東", lat: 35.6719, lng: 139.7993, address: "東京都江東區富岡1-20-3", info: "東京十社之一，江戶最大的八幡宮，深川八幡祭為江戶三大祭之一，也是江戶勸進相撲發祥地。" },
  { name: "龜戶天神社", kind: "神社", pref: "東京都", region: "關東", lat: 35.7024, lng: 139.8197, address: "東京都江東區龜戶3-6-1", info: "東京十社之一，仿太宰府天滿宮建造，太鼓橋與四月下旬的紫藤花最為著名。" },
  { name: "鶴岡八幡宮", kind: "神社", pref: "神奈川県", region: "關東", lat: 35.3258, lng: 139.5564, address: "神奈川縣鎌倉市雪之下2-1-31", info: "鎌倉象徵性神社，由源賴義與源賴朝拓展，段葛參道四季風情迷人。" },
  { name: "高德院（鎌倉大佛）", kind: "寺廟", pref: "神奈川県", region: "關東", lat: 35.3167, lng: 139.5357, address: "神奈川縣鎌倉市長谷4-2-28", info: "供奉高約 11.3 公尺的國寶青銅阿彌陀如來坐像，是鎌倉代表性地標。" },
  { name: "長谷寺（鎌倉）", kind: "寺廟", pref: "神奈川県", region: "關東", lat: 35.3122, lng: 139.5335, address: "神奈川縣鎌倉市長谷3-11-2", info: "以十一面觀音菩薩與海景眺望台聞名，四季花木扶疏，有「鎌倉西國」之稱。" },
  { name: "箱根神社", kind: "神社", pref: "神奈川県", region: "關東", lat: 35.2047, lng: 139.0254, address: "神奈川縣足柄下郡箱根町元箱根80-1", info: "歷史悠久的箱根山岳信仰中心，蘆之湖畔的「平和鳥居」為人氣拍照點。" },
  { name: "江島神社", kind: "神社", pref: "神奈川県", region: "關東", lat: 35.3005, lng: 139.4804, address: "神奈川縣藤澤市江之島2-3-8", info: "由邊津宮、中津宮、奧津宮三社組成，供奉宗像三女神，守護海運與財運。" },
  { name: "川越冰川神社", kind: "神社", pref: "埼玉県", region: "關東", lat: 35.9277, lng: 139.4886, address: "埼玉縣川越市宮下町2-11-3", info: "以結緣信仰與夏季風鈴祭、鯛魚御神籤聞名，鄰近小江戶川越老街。" },
  { name: "喜多院", kind: "寺廟", pref: "埼玉県", region: "關東", lat: 35.9219, lng: 139.4932, address: "埼玉縣川越市小仙波町1-20-1", info: "天台宗關東天台僧正寺院，境內保存江戶城移築建築與五百羅漢石像。" },
  { name: "成田山新勝寺", kind: "寺廟", pref: "千葉県", region: "關東", lat: 35.7862, lng: 140.3182, address: "千葉縣成田市成田1", info: "真言宗智山派大本山，供奉不動明王，每年新年參拜人潮眾多。" },
  { name: "香取神宮", kind: "神宮", pref: "千葉県", region: "關東", lat: 35.8875, lng: 140.5276, address: "千葉縣香取市香取1697-1", info: "下總國一之宮，供奉武神經津主大神，與鹿島神宮同為東國重要聖地。" },
  { name: "日光東照宮", kind: "神社", pref: "栃木県", region: "關東", lat: 36.7581, lng: 139.5988, address: "栃木縣日光市山內2301", info: "供奉德川家康的世界文化遺產，以陽明門、三猿與眠貓雕刻工藝聞名。" },
  { name: "日光山輪王寺", kind: "寺廟", pref: "栃木県", region: "關東", lat: 36.7568, lng: 139.6005, address: "栃木縣日光市山內2300", info: "由勝道上人於奈良時代創建，三佛堂供奉三尊巨大木造佛像。" },
  { name: "鹿島神宮", kind: "神宮", pref: "茨城県", region: "關東", lat: 35.9685, lng: 140.6334, address: "茨城縣鹿嶋市宮中2306-1", info: "常陸國一之宮，供奉武甕槌大神，境內森林深邃並有要石傳說。" },
  { name: "富士山本宮淺間大社", kind: "神社", pref: "静岡県", region: "中部", lat: 35.2275, lng: 138.6101, address: "靜岡縣富士宮市宮町1-1", info: "全國約 1,300 座淺間神社總本宮，境內湧玉池水質清澈，可眺望富士山。" },
  { name: "久能山東照宮", kind: "神社", pref: "静岡県", region: "中部", lat: 34.9636, lng: 138.4682, address: "靜岡縣駿河區根古屋390", info: "德川家康最初安葬之地，本殿採漆塗彩繪建築，可搭纜車俯瞰駿河灣。" },
  { name: "熱田神宮", kind: "神宮", pref: "愛知県", region: "中部", lat: 35.1281, lng: 136.9087, address: "愛知縣名古屋市熱田區神宮1-1-1", info: "自古與伊勢神宮齊名的莊嚴神宮，供奉草薙神劍，境內古木參天。" },
  { name: "大須觀音", kind: "寺廟", pref: "愛知県", region: "中部", lat: 35.1597, lng: 136.8998, address: "愛知縣名古屋市中區大須2-21-47", info: "正式名稱為北野山真福寺寶生院，周邊是大須商店街中心與熱鬧市集。" },
  { name: "諏訪大社（上社本宮）", kind: "神社", pref: "長野県", region: "中部", lat: 35.9982, lng: 138.1197, address: "長野縣諏訪市中洲宮山1", info: "日本最古老神社之一，以每六年舉行一次的御柱祭聞名遐邇。" },
  { name: "善光寺", kind: "寺廟", pref: "長野県", region: "中部", lat: 36.6615, lng: 138.1877, address: "長野縣長野市元善町491", info: "無宗派傳統信仰中心，以「牛牽善光寺」典故與戒壇巡禮體驗聞名。" },
  { name: "永平寺", kind: "寺廟", pref: "福井県", region: "中部", lat: 36.0558, lng: 136.3563, address: "福井縣吉田郡永平寺町志比5-15", info: "由道元禪師於 1244 年開創的曹洞宗大本山，是至今仍嚴格修行的禪寺。" },
  { name: "伏見稻荷大社", kind: "神社", pref: "京都府", region: "關西", lat: 34.9671, lng: 135.7727, address: "京都府京都市伏見區深草藪之內町68", info: "全國稻荷神社總本宮，以綿延稻荷山的千本鳥居與狐狸使者著稱。" },
  { name: "清水寺", kind: "寺廟", pref: "京都府", region: "關西", lat: 34.9949, lng: 135.7850, address: "京都府京都市東山區清水1-294", info: "北法相宗大本山，以懸空木造「清水舞台」與音羽瀑布聞名，世界文化遺產。" },
  { name: "八坂神社", kind: "神社", pref: "京都府", region: "關西", lat: 35.0037, lng: 135.7785, address: "京都府京都市東山區祇園町北側625", info: "位於祇園東端，俗稱祇園社，是京都代表性祭典「祇園祭」淵源地。" },
  { name: "下鴨神社", kind: "神社", pref: "京都府", region: "關西", lat: 35.0392, lng: 135.7730, address: "京都府京都市左京區下鴨泉川町59", info: "正式名稱為賀茂御祖神社，境內擁有原生林「糺之森」，與葵祭密切相關。" },
  { name: "上賀茂神社", kind: "神社", pref: "京都府", region: "關西", lat: 35.0604, lng: 135.7525, address: "京都府京都市北區上賀茂本山339", info: "正式名稱為賀茂別雷神社，雙立圓錐形立砂為其獨特神聖象徵。" },
  { name: "平安神宮", kind: "神宮", pref: "京都府", region: "關西", lat: 35.0160, lng: 135.7824, address: "京都府京都市左京區岡崎西天王町97", info: "為紀念平安遷都 1100 年創建，擁有朱紅應天門與廣闊神苑庭園。" },
  { name: "貴船神社", kind: "神社", pref: "京都府", region: "關西", lat: 35.1217, lng: 135.7629, address: "京都府京都市左京區鞍馬貴船町180", info: "供奉水神，石階燈籠參道四季皆美，以放入水中顯字的「水占御神籤」聞名。" },
  { name: "金閣寺（鹿苑寺）", kind: "寺廟", pref: "京都府", region: "關西", lat: 35.0394, lng: 135.7292, address: "京都府京都市北區金閣寺町1", info: "臨濟宗相國寺派寺院，舍利殿貼滿金箔，倒映在鏡湖池中極具代表性。" },
  { name: "銀閣寺（慈照寺）", kind: "寺廟", pref: "京都府", region: "關西", lat: 35.0270, lng: 135.7982, address: "京都府京都市左京區銀閣寺町2", info: "東山文化代表寺院，以觀音殿、銀沙灘與向月台枯山水庭園著稱。" },
  { name: "南禪寺", kind: "寺廟", pref: "京都府", region: "關西", lat: 35.0112, lng: 135.7937, address: "京都府京都市左京區南禪寺福地町86", info: "日本禪宗最高位寺院，三門宏偉壯闊，境內紅磚水路閣亦為特色景點。" },
  { name: "北野天滿宮", kind: "神社", pref: "京都府", region: "關西", lat: 35.0310, lng: 135.7351, address: "京都府京都市上京區馬喰町", info: "全國天滿宮與天神社總本社，供奉學問之神菅原道真，梅花季與吊燈籠著名。" },
  { name: "松尾大社", kind: "神社", pref: "京都府", region: "關西", lat: 34.9998, lng: 135.6853, address: "京都府京都市西京區嵐山宮町3", info: "京都五社之一（西方守護），自古被奉為釀酒之神，境內有名泉「龜之井」與昭和名園松風苑。" },
  { name: "城南宮", kind: "神社", pref: "京都府", region: "關西", lat: 34.9502, lng: 135.7485, address: "京都府京都市伏見區中島鳥羽離宮町7", info: "京都五社之一（南方守護），以消除方位災厄的「方除」信仰聞名，神苑的枝垂梅與曲水宴著名。" },
  { name: "京都惠美須神社", kind: "神社", pref: "京都府", region: "關西", lat: 35.0007, lng: 135.7726, address: "京都府京都市東山區大和大路通四條下小松町125", info: "都七福神的惠比壽，日本三大惠比壽之一，一月的「十日惠比壽」祈求生意興隆。" },
  { name: "松崎大黑天（妙圓寺）", kind: "寺廟", pref: "京都府", region: "關西", lat: 35.0566, lng: 135.7856, address: "京都府京都市左京區松崎東町31", info: "都七福神的大黑天，位於五山送火「妙法」的山腳下，供奉傳教大師所刻的大黑天像。" },
  { name: "東寺（教王護國寺）", kind: "寺廟", pref: "京都府", region: "關西", lat: 34.9806, lng: 135.7478, address: "京都府京都市南區九條町1", info: "都七福神的毘沙門天，弘法大師空海受賜的真言宗根本道場，五重塔為京都地標與世界遺產。" },
  { name: "六波羅蜜寺", kind: "寺廟", pref: "京都府", region: "關西", lat: 34.9972, lng: 135.7731, address: "京都府京都市東山區五條通大和大路上東", info: "都七福神的弁財天，平安時代空也上人創建，口吐六尊阿彌陀佛的空也上人像為重要文化財。" },
  { name: "赤山禪院", kind: "寺廟", pref: "京都府", region: "關西", lat: 35.0621, lng: 135.8013, address: "京都府京都市左京區修學院開根坊町18", info: "都七福神的福祿壽，比叡山延曆寺的塔頭，守護京都御所的東北鬼門，秋季紅葉名所。" },
  { name: "革堂（行願寺）", kind: "寺廟", pref: "京都府", region: "關西", lat: 35.0167, lng: 135.7674, address: "京都府京都市中京區寺町通竹屋町上行願寺門前町17", info: "都七福神的壽老人，也是西國三十三所第 19 番札所，創建者行圓上人身穿鹿皮而得名「革堂」。" },
  { name: "萬福寺", kind: "寺廟", pref: "京都府", region: "關西", lat: 34.9137, lng: 135.8070, address: "京都府宇治市五之庄三番割34", info: "都七福神的布袋，由明朝渡日僧隱元禪師開創的黃檗宗大本山，伽藍與齋飯（普茶料理）充滿中國風格。" },
  { name: "住吉大社", kind: "神社", pref: "大阪府", region: "關西", lat: 34.6126, lng: 135.4929, address: "大阪府大阪市住吉區住吉2-9-89", info: "全國約 2,300 座住吉神社總本社，反橋拱橋與住吉造本殿具歷史價值。" },
  { name: "大阪天滿宮", kind: "神社", pref: "大阪府", region: "關西", lat: 34.6961, lng: 135.5125, address: "大阪府大阪市北區天神橋2-1-8", info: "大阪人親切稱為「天滿天神」，每年七月天神祭為日本三大祭之一。" },
  { name: "四天王寺", kind: "寺廟", pref: "大阪府", region: "關西", lat: 34.6533, lng: 135.5164, address: "大阪府大阪市天王寺區四天王寺1-11-18", info: "由聖德太子於 593 年創建，是日本佛教官寺起點，保留傳統伽藍配置。" },
  { name: "春日大社", kind: "神社", pref: "奈良県", region: "關西", lat: 34.6814, lng: 135.8484, address: "奈良縣奈良市春日野町160", info: "奈良公園內世界文化遺產，以朱紅社殿、數千座石燈籠與釣燈籠聞名。" },
  { name: "東大寺", kind: "寺廟", pref: "奈良県", region: "關西", lat: 34.6890, lng: 135.8398, address: "奈良縣奈良市雜司町406-1", info: "華嚴宗大本山，大佛殿供奉盧舍那佛坐像，建築規模與歷史地位非凡。" },
  { name: "唐招提寺", kind: "寺廟", pref: "奈良県", region: "關西", lat: 34.6754, lng: 135.7848, address: "奈良縣奈良市五條町1346", info: "由唐代高僧鑑真和上創建，金堂展現盛唐與奈良建築之美，為世界遺產。" },
  { name: "生田神社", kind: "神社", pref: "兵庫県", region: "關西", lat: 34.6946, lng: 135.1905, address: "兵庫縣神戶市中央區下山手通1-2-1", info: "神戶三宮市中心歷史名社，供奉稚日女尊，以結緣與健康祈願聞名。" },
  { name: "書寫山圓教寺", kind: "寺廟", pref: "兵庫県", region: "關西", lat: 34.8966, lng: 134.6602, address: "兵庫縣姬路市書寫2968", info: "西國三十三所第 27 番札所，位於書寫山山頂，摩尼殿與三之堂古意盎然。" },
  { name: "伊勢神宮（內宮）", kind: "神宮", pref: "三重県", region: "關西", lat: 34.4550, lng: 136.7258, address: "三重縣伊勢市宇治館町1", info: "正式名稱為皇大神宮，供奉天照大御神，五十鈴川與托福橫丁氛圍莊嚴。" },
  { name: "伊勢神宮（外宮）", kind: "神宮", pref: "三重県", region: "關西", lat: 34.4878, lng: 136.7056, address: "三重縣伊勢市豐川町279", info: "正式名稱為豐受大神宮，供奉衣食住與產業守護神豐受大御神。" },
  { name: "高野山金剛峯寺", kind: "寺廟", pref: "和歌山県", region: "關西", lat: 34.2136, lng: 135.5844, address: "和歌山縣伊都郡高野町高野山132", info: "弘法大師空海開創的真言宗總本山，與奧之院共同構成高野山聖地。" },
  { name: "熊野本宮大社", kind: "神社", pref: "和歌山県", region: "關西", lat: 33.8406, lng: 135.7733, address: "和歌山縣田邊市本宮町本宮1110", info: "熊野三山之一、全國熊野神社總本宮，附近的大齋原有日本最大的大鳥居，八咫烏為神使。" },
  { name: "熊野速玉大社", kind: "神社", pref: "和歌山県", region: "關西", lat: 33.7311, lng: 135.9837, address: "和歌山縣新宮市新宮1", info: "熊野三山之一，朱紅社殿華麗，境內神木「梛」樹齡約千年，收藏大量國寶古神寶。" },
  { name: "熊野那智大社", kind: "神社", pref: "和歌山県", region: "關西", lat: 33.6693, lng: 135.8901, address: "和歌山縣東牟婁郡那智勝浦町那智山1", info: "熊野三山之一，以日本落差最大的那智瀑布為信仰起源，與青岸渡寺三重塔同框的景色聞名。" },
  { name: "延曆寺", kind: "寺廟", pref: "滋賀県", region: "關西", lat: 35.0706, lng: 135.8414, address: "滋賀縣大津市坂本本町4220", info: "位於比叡山上的天台宗總本山，日本佛教許多宗派祖師皆曾在此修行。" },
  { name: "嚴島神社", kind: "神社", pref: "広島県", region: "中國・四國", lat: 34.2960, lng: 132.3198, address: "廣島縣廿日市市宮島町1-1", info: "建於潮間帶上的寢殿造神社，漲潮時宛如浮於海上，大鳥居為日本三景之一。" },
  { name: "出雲大社", kind: "神社", pref: "島根県", region: "中國・四國", lat: 35.4019, lng: 132.6854, address: "島根縣出雲市大社町杵築東195", info: "供奉大國主大神，以結緣信仰、巨大注連繩與獨特參拜禮儀聞名。" },
  { name: "金刀比羅宮", kind: "神社", pref: "香川県", region: "中國・四國", lat: 34.1841, lng: 133.8104, address: "香川縣仲多度郡琴平町892-1", info: "俗稱「金比羅桑」，需攀登長階梯參拜，是守護航海與旅途安全的名社。" },
  { name: "善通寺", kind: "寺廟", pref: "香川県", region: "中國・四國", lat: 34.2254, lng: 133.7766, address: "香川縣善通寺市善通寺町3-3-1", info: "四國八十八箇所第 75 番札所，為弘法大師空海誕生地，真言宗善通寺派總本山。" },
  { name: "石手寺", kind: "寺廟", pref: "愛媛県", region: "中國・四國", lat: 33.8473, lng: 132.7963, address: "愛媛縣松山市石手2-9-21", info: "四國八十八箇所第 51 番札所，鄰近道後溫泉，以國寶二王門與獨特地下迴廊著名。" },
  { name: "靈山寺（四國一番札所）", kind: "寺廟", pref: "徳島県", region: "中國・四國", lat: 34.1656, lng: 134.4547, address: "德島縣鳴門市大麻町板東塚鼻126", info: "四國遍路第一番札所，許多朝聖者在此整理白衣、斗笠與金剛杖出發。" },
  { name: "太宰府天滿宮", kind: "神社", pref: "福岡県", region: "九州・沖繩", lat: 33.5215, lng: 130.5349, address: "福岡縣太宰府市宰府4-7-1", info: "供奉菅原道真的天滿宮名社，境內有飛梅傳說與心字池，學業祈願興盛。" },
  { name: "櫛田神社", kind: "神社", pref: "福岡県", region: "九州・沖繩", lat: 33.5931, lng: 130.4105, address: "福岡縣博多區上川端町1-41", info: "博多總鎮守，境內常設展示華麗的博多祇園山笠飾山笠，深受在地敬重。" },
  { name: "宇佐神宮", kind: "神宮", pref: "大分県", region: "九州・沖繩", lat: 33.5269, lng: 131.3752, address: "大分縣宇佐市大字南宇佐2859", info: "全國約 40,000 座八幡社總本宮，八幡造建築為國寶，參拜採「二禮四拍手一禮」。" },
  { name: "阿蘇神社", kind: "神社", pref: "熊本県", region: "九州・沖繩", lat: 32.9477, lng: 131.1160, address: "熊本縣阿蘇市一の宮町宮地2083-1", info: "肥後國一之宮，擁有超過兩千年歷史，日本三大樓門之一的樓門已修復重現。" },
  { name: "霧島神宮", kind: "神宮", pref: "鹿児島県", region: "九州・沖繩", lat: 31.8588, lng: 130.8719, address: "鹿児島縣霧島市霧島田口2608-5", info: "坐落於霧島連山懷抱中，朱漆社殿華麗莊嚴，被譽為「西邊的日光東照宮」。" },
  { name: "波上宮", kind: "神社", pref: "沖縄県", region: "九州・沖繩", lat: 26.2206, lng: 127.6713, address: "沖繩縣那霸市若狹1-25-11", info: "沖繩一之宮，建於俯瞰那霸港與大海的珊瑚礁斷崖上，是沖繩代表性神社。" }
];

// 【placeId】內建社寺的 Google placeId 對照表（社寺名稱 → placeId）
// 由管理員在「成員管理」視窗的「社寺 placeId 查詢工具」產生，整行複製後取代下面這一行即可。
// 沒有列在這裡的社寺會沿用「名稱＋位置」比對。
export const PRESET_PLACE_IDS = {
  "北海道神宮": "ChIJk6jwxNwpC18RCNdmWzXijew",
  "函館八幡宮": "ChIJsUFEhvzynl8RFPK9IvNnRPc",
  "岩木山神社": "ChIJoVgNv3dVml8RwN2UzU15ybg",
  "恐山菩提寺": "ChIJfzzUlcY9nF8Rq-lho5eIx-0",
  "中尊寺": "ChIJtQvDPefNiF8RgYKecw5H8eo",
  "毛越寺": "ChIJRdE1NQXOiF8RPvFSstTkNFw",
  "鹽竈神社": "ChIJlxtu_iGaiV8Rq88wWgi2JTE",
  "瑞巖寺": "ChIJwUdFdZ6biV8Rh8mo-3tHHU4",
  "山寺（立石寺）": "ChIJeUV2g-_Oi18RwK-4JcNEe44",
  "明治神宮": "ChIJ5SZMmreMGGARcz8QSTiJyo8",
  "淺草寺": "ChIJ8T1GpMGOGGARDYGSgpooDWw",
  "神田明神": "ChIJ7RsWzB6MGGARi3xBv7bkl_M",
  "東京大神宮": "ChIJq6q63UOMGGAR7zYBKd7iI3I",
  "日枝神社": "ChIJF0MR5MSmH2ARj3x0ov0aQ-8",
  "靖國神社": "ChIJ1UOuDWiMGGARkM6Iv-ZU57U",
  "增上寺": "ChIJC2xnkb6LGGARJL0d222opIg",
  "豪德寺": "ChIJVVUBmZ_zGGARrEy-Ua3psAY",
  "深大寺": "ChIJgfU5LiLwGGARCeLsYGYXInI",
  "鶴岡八幡宮": "ChIJiaqQeLhFGGARtTZQEBCtZ6g",
  "高德院（鎌倉大佛）": "ChIJBbxJ3_JFGGARTO9rLbCTwx4",
  "長谷寺（鎌倉）": "ChIJ1SdxB_RFGGAR0a33ulBh61c",
  "箱根神社": "ChIJtcIqzYuYGWARmuDHR2ij5Ko",
  "江島神社": "ChIJxZW_LuROGGARX3CaDOdyffo",
  "川越冰川神社": "ChIJMzbS6onaGGARXPCQpOZ-zn8",
  "喜多院": "ChIJO3dQdvbaGGARtW67IJWiC-s",
  "成田山新勝寺": "ChIJJ6XDoxqLImAR3cOipbe3fN4",
  "香取神宮": "ChIJkybpsTD4ImARbyF-YAIrxC8",
  "日光東照宮": "ChIJNSAhU8WmH2ARlA7wenFbUKs",
  "日光山輪王寺": "ChIJWdmAw9amH2ARqD-s8qCx3hU",
  "鹿島神宮": "ChIJzy5rbJlVImAReHFf31xaYIU",
  "富士山本宮淺間大社": "ChIJE_h8kefUG2ARt84QZaZLCNg",
  "久能山東照宮": "ChIJ5eGCOiU3GmARbfpaswGky_8",
  "熱田神宮": "ChIJ3abhnht6A2ARu-Y4yDEWlao",
  "大須觀音": "ChIJr3HDSzJ3A2AR6Pctdr3J-yc",
  "諏訪大社（上社本宮）": "ChIJD5HXelhWHGARbAPbHvSJgRg",
  "善光寺": "ChIJhyd2jeKGHWARLg80YfuZ-vQ",
  "永平寺": "ChIJzYo4YsSX-F8R6Sl4_CeuUyw",
  "伏見稻荷大社": "ChIJIW0uPRUPAWAR6eI6dRzKGns",
  "清水寺": "ChIJB_vchdMIAWARujTEUIZlr2I",
  "八坂神社": "ChIJqewQoHkIAWAR6RokWp3Iesc",
  "下鴨神社": "ChIJf438RkAIAWARzM3lfzI7uAM",
  "上賀茂神社": "ChIJceHc0AmoAWARLsqeCrglA1o",
  "平安神宮": "ChIJjch8GOUIAWART0WX2JLZvnU",
  "貴船神社": "ChIJCZEK8wimAWARi1RkteQaAh0",
  "金閣寺（鹿苑寺）": "ChIJvUbrwCCoAWARX2QiHCsn5A4",
  "銀閣寺（慈照寺）": "ChIJ4W9CCwUJAWARyauI6BzKiiU",
  "南禪寺": "ChIJ_fuXcyEJAWARTQDnx6Q5szg",
  "北野天滿宮": "ChIJbeDwe-0HAWARGu4ubMH-Jls",
  "住吉大社": "ChIJAQB8xrvnAGARgh8ATf4d9ac",
  "大阪天滿宮": "ChIJ7xwqpNvmAGARsm6fpyLvNaE",
  "四天王寺": "ChIJIVA6O_jdAGARLWCtv8iBqrY",
  "春日大社": "ChIJ1Wqwa8A5AWARlpXjgoPnl0w",
  "東大寺": "ChIJ3XYIepA5AWARjzzVnT-skPg",
  "唐招提寺": "ChIJ6fd4BwQ7AWARLtqlT3g4xlc",
  "生田神社": "ChIJweCflOOOAGARSAhXB35rPCY",
  "書寫山圓教寺": "ChIJ8XekUFEeVTUReE7cQvDevKU",
  "伊勢神宮（內宮）": "ChIJ8zef3-tQBGARpwz2UzdmCfA",
  "伊勢神宮（外宮）": "ChIJ75HcSIRaBGARx9ty9HE9rqQ",
  "高野山金剛峯寺": "ChIJXVifh3InB2ARxY1UV-2ukyo",
  "延曆寺": "ChIJMyzNoxsKAWARlcl_aAD9XZA",
  "嚴島神社": "ChIJj23HfgTjGmARkNW10PcocjU",
  "出雲大社": "ChIJPRlWKpRcVzUR74S6_K5qanA",
  "金刀比羅宮": "ChIJtSRHH0IkGWARqTAo4c715o0",
  "石手寺": "ChIJSSDm7WTmTzURF-EkY7Pqb74",
  "太宰府天滿宮": "ChIJzfvrKp-bQTURl65fp6vRJLg",
  "櫛田神社": "ChIJV2pTquqRQTURpI1FhH5siaE",
  "宇佐神宮": "ChIJgfs8mVgPRDURvrxWiYvEYf4",
  "阿蘇神社": "ChIJc9MbvBwmQTURC0avzvBfFyA",
  "霧島神宮": "ChIJTYc1w1D8PjURjMzQ3_QGddM",
  "波上宮": "ChIJdT8KUYVp5TQRrCRV4eFRanc"
};

// 【座標修正】內建社寺的座標修正表（社寺名稱 → Google 地圖上的正確座標）
// 由管理員在查詢工具按「更新內建社寺座標」產生，整段複製後取代下面這一行即可。
export const PRESET_COORD_FIXES = {
  "函館八幡宮": { lat: 41.753868, lng: 140.709865 },
  "岩木山神社": { lat: 40.622086, lng: 140.340397 },
  "恐山菩提寺": { lat: 41.328243, lng: 141.089817 },
  "中尊寺": { lat: 39.001575, lng: 141.102812 },
  "毛越寺": { lat: 38.987196, lng: 141.107521 },
  "瑞巖寺": { lat: 38.37201, lng: 141.05981 },
  "喜多院": { lat: 35.917535, lng: 139.488996 },
  "伏見稻荷大社": { lat: 34.967695, lng: 135.779188 },
  "書寫山圓教寺": { lat: 34.888983, lng: 134.660504 },
  "伊勢神宮（外宮）": { lat: 34.487129, lng: 136.703272 },
  "宇佐神宮": { lat: 33.523511, lng: 131.377159 }
};

// 把 placeId 與座標修正套到內建社寺上（之後各檔案讀 PRESET_SHRINES 都會是修正後的資料）
PRESET_SHRINES.forEach((s) => {
  if (PRESET_PLACE_IDS[s.name]) s.placeId = PRESET_PLACE_IDS[s.name];
  const fix = PRESET_COORD_FIXES[s.name];
  if (fix && typeof fix.lat === "number" && typeof fix.lng === "number") {
    s.lat = fix.lat;
    s.lng = fix.lng;
  }
});

// 寫在本檔案的 placeId 與座標（套用雲端資料前的狀態），雲端資料更新時先回到這裡再重新套用
const PRESET_BASE = new Map(PRESET_SHRINES.map((s) => [s.name, { placeId: s.placeId || "", lat: s.lat, lng: s.lng }]));

// 套用管理員工具存在 Firestore（app_config/preset_places）的 placeId 與座標。
// 雲端有的優先；雲端沒有的沿用本檔案的值。由 listeners.js 在登入後呼叫。
export function applyPresetPlaceOverrides(data = {}) {
  const placeIds = data && typeof data.placeIds === "object" ? data.placeIds : {};
  const coords = data && typeof data.coords === "object" ? data.coords : {};
  PRESET_SHRINES.forEach((s) => {
    const base = PRESET_BASE.get(s.name);
    if (!base) return;
    const id = typeof placeIds[s.name] === "string" ? placeIds[s.name] : "";
    if (id) s.placeId = id;
    else if (base.placeId) s.placeId = base.placeId;
    else delete s.placeId;
    const c = coords[s.name];
    const hasFix = c && Number.isFinite(c.lat) && Number.isFinite(c.lng);
    s.lat = hasFix ? c.lat : base.lat;
    s.lng = hasFix ? c.lng : base.lng;
  });
}

// glyph：成就徽章（繪馬）印面上的字；自訂路線沒有 glyph 時用路線名稱第一個字
export const BUILTIN_ROUTES = [
  {
    id: "ise-jingu-route",
    glyph: "伊",
    title: "伊勢神宮兩宮參拜路線",
    category: "神宮巡禮",
    desc: "依循傳統「先外宮、後內宮」順序參拜三重縣伊勢神宮兩大聖域。",
    stops: ["伊勢神宮（外宮）", "伊勢神宮（內宮）"],
    stopDetails: [],
    isCustom: false
  },
  {
    id: "shikoku-henro-highlights",
    glyph: "遍",
    title: "四國遍路精選代表路線",
    category: "佛教朝聖",
    desc: "走訪四國八十八箇所代表寺院與金刀比羅宮，感受遍路文化。",
    stops: ["靈山寺（四國一番札所）", "善通寺", "石手寺", "金刀比羅宮"],
    stopDetails: [],
    isCustom: false
  },
  {
    id: "kansai-kannon-highlights",
    glyph: "西",
    title: "西國・近畿名剎巡禮路線",
    category: "寺院朝聖",
    desc: "串聯京都、奈良與和歌山最具代表性的佛寺聖地。",
    stops: ["清水寺", "東大寺", "延曆寺", "高野山金剛峯寺"],
    stopDetails: [],
    isCustom: false
  },
  {
    id: "kyoto-shrine-sanctuary",
    glyph: "洛",
    title: "京都洛北・洛東名社巡禮",
    category: "神社巡禮",
    desc: "巡遊京都代表性神社與神宮，包含下鴨神社、上賀茂神社與伏見稻荷大社。",
    stops: ["下鴨神社", "上賀茂神社", "八坂神社", "伏見稻荷大社", "平安神宮"],
    stopDetails: [],
    isCustom: false
  },
  {
    id: "tokyo-classic-route",
    glyph: "江",
    title: "東京經典神社・寺院散策路線",
    category: "都市參拜",
    desc: "集結東京最具代表性的神宮、神社與寺廟，適合初次參拜收集。",
    stops: ["明治神宮", "淺草寺", "神田明神", "東京大神宮", "日枝神社"],
    stopDetails: [],
    isCustom: false
  },
  {
    id: "east-shrine-power-route",
    glyph: "関",
    title: "東國三社・日光箱根關東路線",
    category: "神道巡禮",
    desc: "串聯鹿島神宮、香取神宮與日光東照宮、箱根神社等關東名社。",
    stops: ["鹿島神宮", "香取神宮", "日光東照宮", "箱根神社", "鶴岡八幡宮"],
    stopDetails: [],
    isCustom: false
  },
  {
    id: "sanin-sanyo-shrine-route",
    glyph: "雲",
    title: "出雲・嚴島神道聖地路線",
    category: "神道巡禮",
    desc: "連結結緣聖地出雲大社與海上鳥居嚴島神社的經典路線。",
    stops: ["出雲大社", "嚴島神社"],
    stopDetails: [],
    isCustom: false
  },
  {
    id: "kumano-sanzan-route",
    glyph: "熊",
    title: "熊野三山巡禮",
    category: "神道巡禮",
    desc: "走訪世界遺產「紀伊山地的靈場與參拜道」核心的熊野本宮、速玉、那智三大社，自古被稱為「蟻之熊野詣」。",
    stops: ["熊野本宮大社", "熊野速玉大社", "熊野那智大社"],
    stopDetails: [],
    isCustom: false
  },
  {
    id: "tokyo-jissha-route",
    glyph: "十",
    title: "東京十社巡禮",
    category: "神社巡禮",
    desc: "明治初年被列為「准勅祭社」、守護東京的十座神社，1975 年起組成「東京十社めぐり」，可用專用色紙收集各社御朱印。",
    stops: ["根津神社", "芝大神宮", "神田明神", "日枝神社", "赤坂冰川神社", "白山神社", "品川神社", "富岡八幡宮", "王子神社", "龜戶天神社"],
    stopDetails: [],
    isCustom: false
  },
  {
    id: "kyoto-gosha-route",
    glyph: "五",
    title: "京都五社巡禮",
    category: "神社巡禮",
    desc: "依四神相應守護平安京的五社：中央平安神宮、東八坂、西松尾、南城南宮、北上賀茂，集滿可獲「京都五社めぐり」色紙。",
    stops: ["平安神宮", "八坂神社", "松尾大社", "城南宮", "上賀茂神社"],
    stopDetails: [],
    isCustom: false
  },
  {
    id: "miyako-shichifukujin-route",
    glyph: "福",
    title: "都七福神巡禮",
    category: "七福神",
    desc: "號稱日本最古老的七福神巡禮，串聯京都與宇治的七座寺社，正月參拜特別熱鬧。",
    stops: ["京都惠美須神社", "松崎大黑天（妙圓寺）", "東寺（教王護國寺）", "六波羅蜜寺", "赤山禪院", "革堂（行願寺）", "萬福寺"],
    stopDetails: [],
    isCustom: false
  }
];

// 經典地標徽章：name 要和地圖上的社寺同名（內建或社群社寺都可以，用來比對 placeId／位置），glyph 是徽章印面上的字
export const CLASSIC_LANDMARKS = [
  { id: "c-meiji", name: "明治神宮", glyph: "杜", title: "東京神木之心", desc: "收集「明治神宮」御朱印" },
  { id: "c-sensoji", name: "淺草寺", glyph: "雷", title: "雷門與觀音御朱印", desc: "收集「淺草寺」御朱印" },
  { id: "c-fushimi", name: "伏見稻荷大社", glyph: "稲", title: "千本鳥居之印", desc: "收集「伏見稻荷大社」御朱印" },
  { id: "c-kiyomizu", name: "清水寺", glyph: "舞", title: "清水舞台之緣", desc: "收集「清水寺」御朱印" },
  { id: "c-ise-naiku", name: "伊勢神宮（內宮）", glyph: "伊", title: "日本心靈故鄉", desc: "收集「伊勢神宮（內宮）」御朱印" },
  { id: "c-izumo", name: "出雲大社", glyph: "縁", title: "神話結緣之印", desc: "收集「出雲大社」御朱印" },
  { id: "c-itsukushima", name: "嚴島神社", glyph: "鳥", title: "海上朱印之章", desc: "收集「嚴島神社」御朱印" },
  { id: "c-nikko", name: "日光東照宮", glyph: "陽", title: "陽明門華麗之印", desc: "收集「日光東照宮」御朱印" },
  { id: "c-kasuga", name: "春日大社", glyph: "鹿", title: "萬燈籠與神鹿", desc: "收集「春日大社」御朱印" },
  { id: "c-dazaifu", name: "太宰府天滿宮", glyph: "梅", title: "飛梅學問之印", desc: "收集「太宰府天滿宮」御朱印" },
  { id: "c-tsurugaoka", name: "鶴岡八幡宮", glyph: "鶴", title: "鎌倉武家守護", desc: "收集「鶴岡八幡宮」御朱印" },
  { id: "c-kotohira", name: "金刀比羅宮", glyph: "金", title: "金比羅參詣之印", desc: "收集「金刀比羅宮」御朱印" },
  { id: "c-todaiji", name: "東大寺", glyph: "仏", title: "奈良大佛之緣", desc: "收集「東大寺」御朱印" },
  { id: "c-koyasan", name: "高野山金剛峯寺", glyph: "高", title: "弘法大師聖山", desc: "收集「高野山金剛峯寺」御朱印" },
  { id: "c-atsuta", name: "熱田神宮", glyph: "剣", title: "草薙神劍之宮", desc: "收集「熱田神宮」御朱印" },
  { id: "c-fujisan", name: "富士山本宮淺間大社", glyph: "富", title: "富士信仰總本宮", desc: "收集「富士山本宮淺間大社」御朱印" }
];

export const REGION_VIEWS = {
  "ALL": { center: { lat: 36.2, lng: 137.8 }, zoom: 5 },
  "北海道・東北": { center: { lat: 40.8, lng: 141.0 }, zoom: 6 },
  "關東": { center: { lat: 35.7, lng: 139.7 }, zoom: 9 },
  "中部": { center: { lat: 35.8, lng: 137.8 }, zoom: 7 },
  "關西": { center: { lat: 34.8, lng: 135.7 }, zoom: 9 },
  "中國・四國": { center: { lat: 34.5, lng: 133.3 }, zoom: 7 },
  "九州・沖繩": { center: { lat: 32.0, lng: 130.5 }, zoom: 6 }
};
