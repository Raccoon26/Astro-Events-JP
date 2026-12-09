# 등록 정보원별 Cloudflare 호환성 재검토

행사 114개(공식성 확인 95개, 도도부현 47곳) 및 천문 15개 후보를 기존 자료로 분류했다. Source 연결이나 DNS 조회를 새로 실행하지 않았다. 행사/VTuber 레지스트리의 robots·약관 기록은 등록 당시 상태다. 천문 후보는 기존 독립 Registry의 권리 및 접근 검토 대상이다.

전체 등록 건은 현재 **실제 수집 차단**이다. Cloudflare에서 기존 조건을 충족한다고 확인된 정보원은 0개이고, 개별 호스트의 Cloudflare IP 사용 여부나 접근 실패 건수는 미측정이다. Cloudflare IP 대역으로 판명되는 호스트는 TCP 제한으로 접근할 수 없다. 형식과 권리·승인 상태를 구분한다. 운영 승인과 전송 성질을 검증한 후보만 추후 변경할 수 있다. [기존 행사 원장](../../data/sources.json) · [천문 후보와 공식 근거](../../src/astronomy/ingestion/sources.ts)

## 행사·시설·VTuber 패키지

| Source                                                                             | 현 코드 / 분류         | 등록 호스트                       | 관측 형식 | 공식성 / 검토 상태            | robots / 약관                     |
| ---------------------------------------------------------------------------------- | ---------------------- | --------------------------------- | --------- | ----------------------------- | --------------------------------- |
| 札幌市青少年科学館 (src-d677c0702a26d4c517334e6a)                                  | 1 / facility           | www.ssc.slp.or.jp                 | —         | Verified / review             | absent / not-reviewed             |
| DENZAI環境科学館 (src-5ff205878522f4c10b5a1134)                                    | 1 / facility           | www.kujiran.net                   | —         | Verified / review             | absent / not-reviewed             |
| 秋田県児童会館 (src-8b088e291aaf718c9ca1390a)                                      | 5 / facility           | akita-jidoukaikan.com             | —         | Verified / review             | review-required / not-reviewed    |
| 星空探険館スペーシア (src-b441df4d1eae33677fd2d484)                                | 5 / facility           | akitafurusatomura.co.jp           | —         | Review Required / review      | review-required / not-reviewed    |
| 盛岡市子ども科学館 (src-aba73751b396971fd6c6ae4e)                                  | 3 / facility           | kodomokagakukan.com               | —         | Verified / review             | review-required / not-reviewed    |
| 青森市中央市民センター (src-f8f36f9d0a95a6b0e43f084a)                              | 2 / local              | www.city.aomori.aomori.jp         | —         | Verified / review             | review-required / not-reviewed    |
| 八戸市視聴覚センター・児童科学館 (src-cb91986fa05b607fcbe52775)                    | 2 / facility           | www.kagakukan-8.com               | —         | Verified / review             | review-required / not-reviewed    |
| 福島市子どもの夢を育む施設「こむこむ」 (src-6367eac35b7893fae1b5c293)              | 7 / facility           | www.f-shinkoukousha.or.jp         | —         | Verified / review             | review-required / not-reviewed    |
| 田村市星の村天文台 (src-c7fc8bb3850989f05ab64688)                                  | 7 / facility           | www.city.tamura.lg.jp             | —         | Verified / review             | absent / not-reviewed             |
| 仙台市天文台 (src-6e0304e9472f0fa20147c8c0)                                        | 4 / facility           | www.sendai-astro.jp               | —         | Review Required / paused      | unavailable / not-reviewed        |
| 大崎生涯学習センター「パレットおおさき」 (src-312b79d1dd3d70342fa1532d)            | 4 / facility           | www.osakikoiki.jp                 | —         | Verified / review             | review-required / not-reviewed    |
| 北村山視聴覚教育センター (src-52e350bb5b23cca48acc7422)                            | 6 / local              | www.kavec.ed.jp                   | —         | Verified / review             | review-required / not-reviewed    |
| 鶴岡市中央公民館 (src-76e8847d4cbb24b3fbbe612c)                                    | 6 / local              | www.city.tsuruoka.lg.jp           | —         | Verified / review             | absent / not-reviewed             |
| つくばエキスポセンター (src-d014e20222f57fbc6b5da2ba)                              | 8 / facility           | www.expocenter.or.jp              | —         | Review Required / review      | review-required / not-reviewed    |
| 日立シビックセンター科学館 (src-2e41bdbe081b9eae8491210e)                          | 8 / facility           | www.civic.jp                      | —         | Verified / review             | absent / not-reviewed             |
| 栃木県子ども総合科学館 (src-1efb1b051117ed13fedcd74f)                              | 9 / facility           | t-csm.jp                          | —         | Verified / review             | review-required / not-reviewed    |
| さいたま市青少年宇宙科学館 (src-bd92c052a233cb577dcd687b)                          | 11 / facility          | www.city.saitama.lg.jp            | —         | Verified / review             | absent / not-reviewed             |
| さいたま市宇宙劇場 (src-4938df2e02f1d75171ed2ac6)                                  | 11 / facility          | www.ucyugekijo.jp                 | —         | Verified / review             | review-required / not-reviewed    |
| 高崎市少年科学館 (src-e37682006a0b6eb2f4c5532e)                                    | 10 / facility          | www.takasaki-foundation.or.jp     | —         | Review Required / review      | unavailable / not-reviewed        |
| 前橋市児童文化センター (src-a9a0e88b80379ac747cbc81d)                              | 10 / facility          | www.city.maebashi.gunma.jp        | —         | Verified / review             | absent / not-reviewed             |
| コニカミノルタプラネタリアTOKYO (src-d41497a6129b53988f59b61f)                     | 13 / facility          | planetarium.konicaminolta.jp      | —         | Verified / review             | review-required / not-reviewed    |
| 港区立みなと科学館 (src-2238166db88b09e1891b3390)                                  | 13 / facility          | minato-kagaku.tokyo               | —         | Verified / review             | review-required / not-reviewed    |
| かわさき宙と緑の科学館 (src-7a59f3359bcb612237f48c73)                              | 14 / facility          | www.nature-kawasaki.jp            | —         | Verified / review             | review-required / not-reviewed    |
| はまぎんこども宇宙科学館 (src-6bfe364acc6f786c98c0d6f7)                            | 14 / facility          | www.yokohama-kagakukan.jp         | —         | Verified / review             | absent / not-reviewed             |
| 千葉市科学館 (src-efa5417978bee8fe4a7d7484)                                        | 12 / facility          | www.kagakukanq.com                | —         | Verified / review             | absent / not-reviewed             |
| 白井市文化センター・プラネタリウム (src-d95778513e0457b080f63339)                  | 12 / facility          | www.center.shiroi.chiba.jp        | —         | Verified / review             | review-required / not-reviewed    |
| 長野市立博物館 (src-7afd6c2bdd7d221bc6d9142e)                                      | 20 / facility          | www.city.nagano.nagano.jp         | —         | Verified / review             | absent / not-reviewed             |
| 佐久市子ども未来館 (src-effe24507451ca5a1c699984)                                  | 20 / facility          | kodomomiraikan.jp                 | —         | Verified / review             | absent / not-reviewed             |
| 山梨県立科学館 (src-80beb6a80c7af9c125d0df97)                                      | 19 / facility          | www.kagakukan.pref.yamanashi.jp   | —         | Verified / review             | absent / not-reviewed             |
| 柏崎市立博物館 (src-7803979a6cbe400e4aa555e7)                                      | 15 / facility          | www.city.kashiwazaki.lg.jp        | —         | Verified / review             | review-required / not-reviewed    |
| 新潟県立自然科学館 (src-8e0c0817738830ccad73245f)                                  | 15 / facility          | www.sciencemuseum.jp              | —         | Review Required / review      | review-required / not-reviewed    |
| 福井市自然史博物館分館「セーレンプラネット」 (src-bfd1e76bcfb649fc46a13aef)        | 18 / facility          | www.fukui-planet.com              | —         | Review Required / review      | absent / not-reviewed             |
| 福井県児童科学館「エンゼルランドふくい」 (src-771839d1f3004772efe76fab)            | 18 / facility          | angelland.or.jp                   | —         | Verified / review             | review-required / not-reviewed    |
| 金沢市キゴ山天体観察センター「銀河の里キゴ山」 (src-095eaa748774b1cb0740025a)      | 17 / facility          | www4.city.kanazawa.lg.jp          | —         | Verified / review             | review-required / not-reviewed    |
| いしかわ子ども交流センター (src-8d64757e74aadb578f730204)                          | 17 / facility          | www.i-oyacomi.net                 | —         | Review Required / review      | review-required / not-reviewed    |
| 黒部市吉田科学館 (src-68e66ae0242e0656b3e9eba8)                                    | 16 / facility          | kysm.or.jp                        | —         | Verified / review             | review-required / not-reviewed    |
| 富山市科学博物館 (src-3f8685ff2f20418bd57d2020)                                    | 16 / facility          | www.tsm.toyama.toyama.jp          | —         | Verified / review             | review-required / not-reviewed    |
| 月光天文台 (src-47e4a6763db03d6f0fbb36cb)                                          | 22 / facility          | gekkou.or.jp                      | —         | Verified / review             | review-required / not-reviewed    |
| 富士川楽座 わいわい劇場 (src-a447c83efad3aa8d39da98c7)                             | 22 / facility          | fujikawarakuza.co.jp              | —         | Review Required / review      | review-required / not-reviewed    |
| 豊橋市視聴覚教育センター (src-cd05718c11d49d8dfd3b6350)                            | 23 / local             | www.toyohaku.gr.jp                | —         | Verified / review             | absent / not-reviewed             |
| 豊川市ジオスペース館 (src-288822175c87d8cbe5bab8f7)                                | 23 / facility          | libweb.lib.city.toyokawa.aichi.jp | —         | Verified / review             | review-required / not-reviewed    |
| 岐阜市科学館 (src-ad728ba85f34756f77e744da)                                        | 21 / facility          | www.city.gifu.lg.jp               | —         | Verified / review             | review-required / not-reviewed    |
| 西美濃プラネタリウム (src-d5cd2163816358d100dff0a7)                                | 21 / facility          | www.town.ibigawa.lg.jp            | —         | Verified / review             | absent / not-reviewed             |
| 四日市市立博物館 (src-bcec419bbc8799f468ddc4ff)                                    | 24 / facility          | www.city.yokkaichi.mie.jp         | —         | Verified / review             | absent / not-reviewed             |
| 岡三デジタルドームシアター　神楽洞夢 (src-ebb4a67b6c90fb976d8b6add)                | 24 / facility          | www.kagura-dome.jp                | —         | Verified / review             | absent / not-reviewed             |
| 大津市科学館 (src-e0ef785be5a0b6eab1f37321)                                        | 25 / facility          | www.otsu.ed.jp                    | —         | Review Required / review      | absent / not-reviewed             |
| デジタルスタードーム ほたる(琵琶湖マリオットホテル) (src-b47b7c2c410a24620b91b896) | 25 / facility          | www.biwako-marriott.com           | —         | Verified / review             | absent / not-reviewed             |
| 大阪市立科学館 (src-a942c6e81f961133400b3202)                                      | 27 / facility          | www.sci-museum.jp                 | —         | Verified / review             | review-required / not-reviewed    |
| 星カフェ SPICA (src-c86a231f4984ee0966a2f398)                                      | 27 / facility          | cafespica.com                     | —         | Verified / review             | absent / not-reviewed             |
| 文化パルク城陽プラネタリウム (src-f74e8cdda3b7b2605f95fb55)                        | 26 / facility          | www.bunkaparcjoyo.net             | —         | Review Required / unsupported | not-checked / not-reviewed        |
| 京都市青少年科学センター (src-34948e02ddc8e41fae6db554)                            | 26 / facility          | www.edu.city.kyoto.jp             | —         | Review Required / review      | not-checked / not-reviewed        |
| 紀美野町立みさと天文台 (src-d871afa07380c0f251bcac80)                              | 30 / facility          | www.obs.jp                        | —         | Review Required / unsupported | not-checked / not-reviewed        |
| 和歌山市立こども科学館 (src-371637f547add4307c5d892d)                              | 30 / facility          | kodomo123.jp                      | —         | Review Required / unsupported | not-checked / not-reviewed        |
| バンドー神戸青少年科学館 (src-3fca2796a898c74eae6e5af1)                            | 28 / facility          | www.kobe-kagakukan.jp             | —         | Verified / review             | absent / not-reviewed             |
| 伊丹市立こども文化科学館 (src-20e71b1e0ac9c3473cf2a5ac)                            | 28 / facility          | www.city.itami.lg.jp              | —         | Verified / review             | absent / not-reviewed             |
| 米子市児童文化センター (src-648a89c457865625be5f4a9e)                              | 31 / facility          | yonagobunka.net                   | —         | Verified / review             | absent / not-reviewed             |
| さじアストロパーク (src-8f88ea27a2dbd298a44fa67e)                                  | 31 / facility          | www.city.tottori.lg.jp            | —         | Verified / review             | absent / not-reviewed             |
| 島根県立三瓶自然館サヒメル (src-4b146489d128f6dfbb765cd7)                          | 32 / facility          | www.nature-sanbe.jp               | —         | Verified / review             | absent / not-reviewed             |
| 人と科学の未来館サイピア (src-449812c91f47d764844b3d15)                            | 33 / facility          | www.sci-pia.pref.okayama.jp       | —         | Review Required / unsupported | not-checked / not-reviewed        |
| 倉敷科学センター (src-6d2c0e085c480841d8575a02)                                    | 33 / facility          | kurakagaku.jp                     | —         | Verified / review             | review-required / not-reviewed    |
| ジミー・カーターシビックセンター (src-036870d5d98d08eff185d01e)                    | 34 / facility          | cartercenter.jp                   | —         | Verified / review             | review-required / not-reviewed    |
| 5-Daysこども文化科学館（広島市こども文化科学館） (src-09054fbfb2244b2024f3db63)    | 34 / facility          | www.pyonta.city.hiroshima.jp      | —         | Review Required / review      | unavailable / not-reviewed        |
| 高松市こども未来館 (src-afe5f5ae453342732c7add72)                                  | 37 / facility          | takamatsu-miraie.com              | —         | Verified / review             | unavailable / not-reviewed        |
| さぬきこどもの国 (src-11ca2d95543176c3ddc74629)                                    | 37 / facility          | www.sanuki.or.jp                  | —         | Review Required / review      | unavailable / not-reviewed        |
| 徳島県立あすたむらんど子ども科学館 (src-7a8f9e6f5d5b06016c3c9609)                  | 36 / facility          | asutamuland.jp                    | —         | Verified / review             | review-required / not-reviewed    |
| 高知みらい科学館 (src-4891ab29ccfba705b21b168b)                                    | 39 / facility          | otepia.kochi.jp                   | —         | Verified / review             | review-required / not-reviewed    |
| 星ふるヴィレッジTENGU (src-1162efb378d8c9e6930f521b)                               | 39 / facility          | village-tengu.com                 | —         | Verified / review             | absent / not-reviewed             |
| 愛媛県総合科学博物館 (src-595200f8ae0989b698c5acc9)                                | 38 / facility          | www.i-kahaku.jp                   | —         | Verified / review             | not-checked / not-reviewed        |
| スペースLABO（北九州市科学館） (src-66cf6fe35901d3544974667c)                      | 40 / facility          | www.kitakyushuspacelabo.jp        | —         | Verified / review             | review-required / not-reviewed    |
| 福岡市科学館 (src-3300fd1b18b83e74b4869196)                                        | 40 / facility          | www.fukuokacity-kagakukan.jp      | —         | Verified / review             | review-required / not-reviewed    |
| 佐賀県立宇宙科学館 (src-1b3119551ded4ee8163dfacd)                                  | 41 / facility          | www.yumeginga.jp                  | —         | Verified / review             | unavailable / not-reviewed        |
| 長崎市科学館 (src-78f9ffa25c1b54ae24d0bbf5)                                        | 42 / facility          | www.nagasaki-kagakukan.jp         | —         | Verified / review             | review-required / not-reviewed    |
| 佐世保市少年科学館「星きらり」 (src-f294772f0aa6b92a12515e58)                      | 42 / facility          | www.city.sasebo.lg.jp             | —         | Verified / review             | absent / not-reviewed             |
| 熊本市立熊本博物館 (src-82fa49a5f71aa138c9a6b788)                                  | 43 / facility          | kumamoto-city-museum.jp           | —         | Verified / review             | review-required / not-reviewed    |
| 南阿蘇ルナ天文台 (src-1e651261eb5db76bfc7471c5)                                    | 43 / facility          | luna-observatory.com              | —         | Verified / review             | review-required / not-reviewed    |
| JX金属 関崎みらい海星館（関崎海星館） (src-423a32dbd030ced2b8aada35)               | 44 / facility          | kaiseikan.jp                      | —         | Verified / review             | review-required / not-reviewed    |
| 宮崎科学技術館 (src-209c6c03f5274fa5498effcf)                                      | 45 / facility          | cosmoland.miyabunkyo.com          | —         | Verified / review             | unavailable / not-reviewed        |
| 鹿児島市立科学館 (src-cabe3956a241f1e4524ecfa7)                                    | 46 / facility          | www.k-kagaku.jp                   | —         | Verified / review             | review-required / not-reviewed    |
| 鹿児島県立博物館 (src-c0711208f071065bab41609a)                                    | 46 / facility          | www.pref.kagoshima.jp             | —         | Review Required / unsupported | not-checked / not-reviewed        |
| 牧志駅前ほしぞら公民館 (src-1ceff63417e4baf0025c6061)                              | 47 / local             | www.city.naha.okinawa.jp          | —         | Verified / review             | review-required / not-reviewed    |
| いしがき島 星ノ海プラネタリウム (src-47d8721e0f0f8d3eda2764ef)                     | 47 / facility          | ishigakijima-planetarium.jp       | —         | Verified / review             | review-required / not-reviewed    |
| 星つむぎの村 (src-7a1f46aca4dfd64d010210d8)                                        | 19 / facility          | hoshitsumugi.main.jp              | —         | Review Required / unsupported | not-checked / not-reviewed        |
| 大塔コスミックパーク星のくに (src-a6bf717c2e294a3285099e74)                        | 29 / local             | www.gojo.ne.jp                    | —         | Verified / paused             | unavailable / not-reviewed        |
| 防府市青少年科学館ソラール (src-8ac5ac7e03379d85297dc6d0)                          | 35 / facility          | solar-hofu.com                    | —         | Verified / review             | review-required / review-required |
| JAXA筑波宇宙センター (src-ac560248e4812cdb00c501c1)                                | 8 / space-development  | visit-tsukuba.jaxa.jp             | —         | Verified / review             | absent / review-required          |
| JAXA相模原キャンパス特別公開 (src-8dfda51de386df2f6c1cbf55)                        | 14 / space-development | www.isas.jaxa.jp                  | —         | Verified / review             | unavailable / not-reviewed        |
| 国立極地研究所 南極・北極科学館 (src-22951c07585d6668be3f6ce7)                     | 13 / research          | www.nipr.ac.jp                    | —         | Verified / review             | review-required / not-reviewed    |
| JAMSTEC BASE (src-a2551384225296805dfe136b)                                        | 14 / research          | www.jamstec.go.jp                 | —         | Verified / review             | review-required / review-required |
| 京都大学附属天文台 (src-d776dad7339f3af2815c40c7)                                  | 26 / research          | www.kwasan.kyoto-u.ac.jp          | —         | Verified / review             | review-required / not-reviewed    |
| 国立天文台 (src-9090b70f444bd461d3cc63a1)                                          | 13 / research          | www.nao.ac.jp                     | —         | Verified / review             | not-checked / not-reviewed        |
| 奈良市教育センター キッズ学びのフロア (src-b2e721b83d7577d612b0df9a)               | 29 / local             | www.city.nara.lg.jp               | —         | Verified / review             | not-checked / not-reviewed        |
| 和歌山市西コミュニティセンター (src-3970551e9455f6277bd91ae9)                      | 30 / local             | bunkyonomori.jp                   | —         | Verified / review             | not-checked / not-reviewed        |
| 宇推くりあ (src-f224deb9d8ceed9ec75c723e)                                          | — / vtuber             | clearusui.com                     | —         | Verified / review             | not-checked / not-reviewed        |
| 月女神イチ (src-befb6fcd307b920379a9da8f)                                          | — / vtuber             | www.youtube.com                   | —         | Verified / unsupported        | not-checked / not-reviewed        |
| 猫谷ここな (src-50800560295ff7f99cbf8240)                                          | — / vtuber             | twitcasting.tv                    | —         | Review Required / unsupported | not-checked / not-reviewed        |
| 星見まどか (src-f2b6577b992a4c8ef2caaa84)                                          | — / vtuber             | www.youtube.com                   | —         | Verified / unsupported        | not-checked / not-reviewed        |
| ひろのまきば天文台 (src-ca9b75b93e6b78eff504bdc9)                                  | 3 / astronomy          | www.town.hirono.iwate.jp          | html      | Verified / review             | not-checked / not-reviewed        |
| 秋田県総合教育センター 天文施設 (src-30e2aa22178d5afcd837d708)                     | 5 / local              | www.pref.akita.lg.jp              | html      | Verified / review             | not-checked / not-reviewed        |
| 益子町天体観測施設スペース250 (src-4c091e2810aa5e8c1253db93)                       | 9 / astronomy          | www.town.mashiko.lg.jp            | html      | Verified / review             | not-checked / not-reviewed        |
| 桐生市立図書館 天体観察イベント (src-4b873146ed6dda3a669c9823)                     | 10 / local             | www.city.kiryu.lg.jp              | html      | Verified / review             | not-checked / not-reviewed        |
| 柏崎市立博物館 星空観察会 (src-fc449908db2a6c09259bad3d)                           | 15 / local             | www.city.kashiwazaki.lg.jp        | html      | Verified / review             | not-checked / not-reviewed        |
| 柳田星の観察館 満天星 (src-c478b81e629e2aac3e4fc52d)                               | 17 / astronomy         | www.town.noto.lg.jp               | html      | Verified / review             | not-checked / not-reviewed        |
| 福井県自然保護センター 天文プログラム (src-f712dedfdbf4112ccf02aac8)               | 18 / astronomy         | fncc.pref.fukui.lg.jp             | html      | Verified / review             | not-checked / not-reviewed        |
| 敦賀市こどもの国（児童文化センター） (src-8f55754f0f3a5d64536ce2b4)                | 18 / local             | www.city.tsuruga.lg.jp            | html      | Verified / review             | not-checked / not-reviewed        |
| 甲賀市みなくち子どもの森 (src-1c357b077395c56ba6cf6fb8)                            | 25 / local             | www.city.koka.lg.jp               | html      | Verified / review             | not-checked / not-reviewed        |
| 有田川町天文クラブ観望会 (src-d0d03622215188e9ddc08916)                            | 30 / local             | www.town.aridagawa.lg.jp          | html      | Verified / review             | not-checked / not-reviewed        |
| 倉敷科学センター 文化財観測室の公開情報 (src-4f82c86cef90a56a91bd1bdc)             | 33 / local             | www.city.kurashiki.okayama.jp     | html      | Verified / review             | not-checked / not-reviewed        |
| 山口県立山口博物館 天文 (src-85ef46f2faca1be2d45d923d)                             | 35 / facility          | www.yamahaku.pref.yamaguchi.lg.jp | html      | Verified / review             | not-checked / not-reviewed        |
| 南阿波サンライン星空観察会 公式記録 (src-bce46e50154de2e8852db93e)                 | 36 / local             | www.pref.tokushima.lg.jp          | html      | Verified / review             | not-checked / not-reviewed        |
| 芸西天文学習館 観測会案内 (src-91ef53aa8e898a2cc450092b)                           | 39 / astronomy         | www.pref.kochi.lg.jp              | html      | Verified / review             | not-checked / not-reviewed        |
| 佐賀市星空学習館 (src-8ce91bfabf1e9e40f3ad41d7)                                    | 41 / astronomy         | www.city.saga.lg.jp               | html      | Verified / review             | not-checked / not-reviewed        |
| 梅園の里天文台 天球館 (src-4b89a299088278d2fb062b1f)                               | 44 / astronomy         | www.city.kunisaki.oita.jp         | html      | Verified / review             | not-checked / not-reviewed        |
| 星の燈台たちばな天文台 (src-e57ce33656a6947baa5d6e4b)                              | 45 / astronomy         | www.city.miyakonojo.miyazaki.jp   | html      | Verified / review             | not-checked / not-reviewed        |
| 南さつま市天体観測施設 コリノ天文台 (src-7011ca8fd00385a20097937d)                 | 46 / local             | www.city.minamisatsuma.lg.jp      | html      | Verified / review             | not-checked / not-reviewed        |

## 천문 콘텐츠 후보

| Source                                                 | 등록 호스트                | 어댑터     | 분야                                               | 승인 / 접근 상태             |
| ------------------------------------------------------ | -------------------------- | ---------- | -------------------------------------------------- | ---------------------------- |
| NASA (nasa)                                            | www.nasa.gov               | rss        | news, mission                                      | 승인 대기 / public-candidate |
| NASA APOD (nasa-apod)                                  | api.nasa.gov               | apod       | official-photo                                     | 승인 대기 / key-candidate    |
| NASA Image and Video Library (nasa-library)            | images-api.nasa.gov        | nasa-media | official-photo, history                            | 승인 대기 / public-candidate |
| ESA (esa)                                              | www.esa.int                | rss        | news, mission                                      | 승인 대기 / pending          |
| ESA/Hubble (esa-hubble)                                | esahubble.org              | html-meta  | official-photo, news                               | 승인 대기 / pending          |
| ESA/Webb (esa-webb)                                    | esawebb.org                | html-meta  | official-photo, news                               | 승인 대기 / pending          |
| ESO (eso)                                              | www.eso.org                | html-meta  | official-photo, news, observing-guide              | 승인 대기 / pending          |
| JAXA (jaxa)                                            | www.jaxa.jp                | html-meta  | news, mission                                      | 승인 대기 / pending          |
| ISAS (isas)                                            | www.isas.jaxa.jp           | html-meta  | news, mission, research                            | 승인 대기 / pending          |
| 国立天文台 (naoj)                                      | www.nao.ac.jp              | html-meta  | news, phenomenon, seasonal-target, observing-guide | 승인 대기 / pending          |
| 国立極地研究所 (nipr)                                  | www.nipr.ac.jp             | html-meta  | news, research                                     | 승인 대기 / pending          |
| NOAA SWPC (noaa-swpc)                                  | services.swpc.noaa.gov     | swpc-kp    | space-weather                                      | 승인 대기 / public-candidate |
| arXiv (arxiv)                                          | export.arxiv.org           | arxiv      | research                                           | 승인 대기 / pending          |
| 東京大学 天文学専攻 (utokyo)                           | www.astron.s.u-tokyo.ac.jp | html-meta  | research, news                                     | 승인 대기 / pending          |
| Center for Astrophysics \| Harvard & Smithsonian (cfa) | www.cfa.harvard.edu        | html-meta  | research, news, official-photo                     | 승인 대기 / pending          |
