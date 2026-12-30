import { regulations } from '../../modules/competitions/contract.ts';
import { cupsOf, ENGLISH, FRENCH, resultsOf } from './real-europe.ts';
import { GUESTS } from './real-guests.ts';
import { SPANISH } from './real-neighbours.ts';
import type { NamePool } from './names.ts';

const w = (s: string): string[] => s.trim().split(/\s+/);
/** Na Coreia o sobrenome vem primeiro: por isso ele ocupa aqui o lugar do prenome. */
const KOREAN: NamePool = {
  given: w(`Kim Lee Park Choi Jung Kang Cho Yoon Jang Lim Han Oh Seo Shin Kwon Hwang Ahn Song Ryu Hong Jeon Ko Moon Yang Son Bae Baek Heo Nam Shim Noh Ha Kwak Sung Cha Joo Woo Koo Min Yoo Na Jin Eom Won Chae Cheon Bang Gong`),
  family: w(`Min-jun Seo-jun Do-yun Ye-jun Si-woo Ha-jun Ji-ho Ju-won Ji-hu Jun-seo Hyun-woo Ji-hoon Jun-ho Sung-min Dong-hyun Sang-hoon Young-ho Jin-woo Min-seok Tae-hyun Woo-jin Seung-hyun Jae-hyun Min-kyu Kyung-ho
    Chang-min Dae-won Jong-soo Hyun-jun Seung-ho Jae-won Dong-jun Kwang-ho Sang-min Tae-woo Myung-jin In-sung Hyuk-jin Gyu-seong Yong-hwan Byung-chul Ki-hyun Won-jae Jung-hoon Hee-chan Se-hun Eun-seong Joon-young Chan-woo Bo-kyung`),
};
/** Também na China o sobrenome vem primeiro. */
const CHINESE: NamePool = {
  given: w(`Wang Li Zhang Liu Chen Yang Zhao Huang Zhou Wu Xu Sun Hu Zhu Gao Lin He Guo Ma Luo Liang Song Zheng Xie Han Tang Feng Yu Dong Xiao Cheng Cao Yuan Deng Fu Shen Zeng Peng Lü Su Lu Jiang Cai Jia Ding Wei Xue Ye Yan Pan`),
  family: w(`Wei Lei Jun Yong Jie Tao Chao Qiang Peng Bin Hao Ming Xiang Kai Rui Hang Long Bo Yu Xin Zihao Haoran Yuxuan Junjie Tianyu Zhiwei Jianguo Weimin Xiaolong Haifeng Guoqiang Wenhao Mingyu Yifan Zhengyu Shaohua Dawei Yuhao Zixuan Jiahao
    Pengfei Shihao Tianyi Chengdong Linpeng Yuning Jingdao Xinghan Haoyang Zhenyu`),
};
const JAPANESE: NamePool = {
  given: w(`Haruto Yuto Sota Yuki Hayato Haruki Ryusei Koki Sora Kenta Takumi Daiki Ryota Shota Kaito Riku Ren Tsubasa Naoki Kazuki Yuya Takuya Kohei Shunsuke Daichi Yusuke Keita Hiroki Ryo Kento Tomoya Masato Shogo
    Junya Taiki Kosuke Makoto Hiroto Satoshi Akira Kenji Shinji Takashi Yoshiki Wataru Genki Reo Ryuji Tatsuya Yamato`),
  family: w(`Sato Suzuki Takahashi Tanaka Ito Watanabe Yamamoto Nakamura Kobayashi Kato Yoshida Yamada Sasaki Yamaguchi Matsumoto Inoue Kimura Hayashi Shimizu Yamazaki Mori Abe Ikeda Hashimoto Yamashita Ishikawa Nakajima
    Maeda Fujita Ogawa Goto Okada Hasegawa Murakami Kondo Ishii Saito Sakamoto Endo Aoki Fujii Nishimura Fukuda Ota Miura Fujiwara Okamoto Matsuda Nakagawa Nakano Harada Ono Tamura Takeuchi Kaneko Wada Nakayama Ishida
    Ueda Morita Hara Shibata Sakai Kudo Yokoyama Miyazaki Miyamoto Uchida Takagi Ando Taniguchi Ohno Maruyama Imai Kono Fujimoto Murata Takeda Ueno Sugiyama Masuda Sugawara Hirano Kojima Otsuka Chiba Kubo Matsui`),
};
const ARABIC = w(`Mohammed Ahmed Abdullah Ali Khalid Omar Hassan Hussein Ibrahim Yousef Salem Saad Fahad Sultan Nasser Faisal Saleh Majed Hamad Rashid Saeed Mansour Abdulrahman Abdulaziz Turki Bandar Talal Waleed Tariq Ziyad
    Mubarak Jassim Khalifa Hamdan Marwan Adel Sami Nawaf Badr Rayan Yasser Hatem Osama Anas Musab Ayman Firas Mazen Riyad Hisham`);
const GULF: NamePool = { given: ARABIC, family: ['Al-Dosari', 'Al-Ghamdi', 'Al-Qahtani', 'Al-Shehri', 'Al-Harbi', 'Al-Otaibi', 'Al-Zahrani', 'Al-Shammari', 'Al-Mutairi', 'Al-Subaie', 'Al-Anazi', 'Al-Malki', 'Al-Yami', 'Al-Najjar', 'Al-Hajri', 'Al-Marri',
  'Al-Kaabi', 'Al-Mansoori', 'Al-Hammadi', 'Al-Blooshi', 'Al-Ali', 'Al-Naqbi', 'Al-Shamsi', 'Al-Ketbi', 'Al-Junaibi', 'Al-Mazrouei', 'Al-Kuwari', 'Al-Sulaiti', 'Al-Naimi', 'Al-Mohannadi', 'Al-Hamad', 'Al-Saadi', 'Al-Jaber', 'Al-Faraj', 'Al-Bishi',
  'Al-Asmari', 'Al-Khaibari', 'Al-Balawi', 'Al-Johani', 'Al-Rashidi', 'Al-Omari', 'Al-Hashemi', 'Al-Nuaimi', 'Al-Suwaidi', 'Al-Dhaheri', 'Al-Ahbabi', 'Al-Rumaithi', 'Al-Thani', 'Al-Emadi', 'Al-Kubaisi'] };
const EGYPTIAN: NamePool = {
  given: w(`Mohamed Ahmed Mahmoud Mostafa Amr Karim Omar Hossam Tarek Hassan Hussein Khaled Ibrahim Islam Marwan Ramy Sherif Tamer Walid Youssef Ziad Ayman Ashraf Bassem Emad Essam Hany Hatem Hazem Hesham Mido Nabil Osama Ramadan Saad
    Salah Samir Seif Wael Yasser Abdallah Abdelrahman Ali Adel Akram Fathi Gamal Magdy Medhat Nasser`),
  family: ['Hassan', 'Ibrahim', 'Mahmoud', 'Mostafa', 'Abdel Aziz', 'Abdel Rahman', 'Fathy', 'Gaber', 'Gomaa', 'Hamdy', 'Hegazy', 'Kamal', 'Khalil', 'Mansour', 'Metwally', 'Morsy', 'Nabil', 'Naguib', 'Ragab', 'Ramadan', 'Rashad', 'Refaat', 'Saber', 'Said', 'Salem',
    'Samy', 'Shaaban', 'Shawky', 'Sobhy', 'Soliman', 'Tawfik', 'Wahba', 'Youssef', 'Zaki', 'El-Sayed', 'El-Masry', 'El-Sharkawy', 'El-Banna', 'El-Gendy', 'El-Khouly', 'Ashour', 'Atef', 'Awad', 'Badawy', 'Darwish', 'Eid', 'Farouk', 'Fouad', 'Galal', 'Helmy'],
};
const MAGHREB: NamePool = {
  given: w(`Mohamed Ahmed Youssef Amine Ayoub Achraf Hamza Ilyas Anas Bilal Karim Mehdi Nabil Omar Oussama Rachid Reda Said Soufiane Tarik Walid Yassine Zakaria Abdelhak Abdelkader Adel Aymen Badr Fares Farid Hakim Hichem Houssem Islam Ismail
    Khaled Lotfi Mounir Mourad Nassim Riad Sofiane Samir Seifeddine Taha Wassim Yacine Zinedine Marouane Ghailene`),
  family: ['Benali', 'Bensaid', 'Boukhari', 'Belkacem', 'Bouzid', 'Cherif', 'Haddad', 'Hamdi', 'Mansouri', 'Mebarki', 'Meziane', 'Saidi', 'Slimani', 'Trabelsi', 'Jaziri', 'Khelifi', 'Mejri', 'Gharbi', 'Ben Amor', 'Ben Youssef', 'Ben Salah', 'Bouazizi', 'Chaabane',
    'Dridi', 'Ferjani', 'Hammami', 'Jebali', 'Karoui', 'Laabidi', 'Mathlouthi', 'El Idrissi', 'El Amrani', 'El Fassi', 'Alaoui', 'Bennani', 'Berrada', 'Chraibi', 'Tazi', 'Lahlou', 'Ouali', 'Ziani', 'Zerrouki', 'Yahiaoui', 'Rahmani', 'Lounes', 'Kaci', 'Hadj', 'Brahimi',
    'Amrani', 'Benchekroun'],
};
const SOUTH_AFRICAN: NamePool = {
  given: w(`Thabo Sipho Themba Lebo Mandla Sibusiso Bongani Lucky Tshepo Kagiso Teboho Mpho Siyabonga Nkosinathi Sandile Thulani Vusi Zakhele Andile Ayanda Lwazi Luyanda Musa Njabulo Nhlanhla Khanyiso Katlego Karabo Kabelo Itumeleng Hlompho
    Given Innocent Justice Patrick Percy Pule Ricardo Ronwen Sifiso Siphelele Tebogo Thembinkosi Tumelo Wandile Xolani Yanga Keagan Grant Ethan`),
  family: w(`Nkosi Dlamini Ndlovu Khumalo Mokoena Sithole Mahlangu Zulu Mthembu Mkhize Radebe Molefe Ngcobo Cele Buthelezi Zwane Gumede Mabaso Maseko Mbatha Mhlongo Modise Mofokeng Mokwena Motaung Moloi Mtshali Naidoo Nene Ngwenya Nhlapo Ntuli
    Nxumalo Phiri Pillay Sebola Shabalala Shongwe Sibiya Tau Tshabalala Vilakazi Xaba Zungu Botha Jacobs Williams Adams Petersen Fortuin`),
};
const PERSIAN: NamePool = {
  given: w(`Mohammad Ali Reza Hossein Mehdi Amir Saeed Hamid Majid Milad Morteza Mojtaba Vahid Omid Ehsan Farshad Farhad Siamak Shahin Shahab Sina Soroush Peyman Payam Pouya Ramin Rouzbeh Saman Sajjad Siavash Arash Ario Armin Babak Behnam
    Behzad Danial Davoud Ebrahim Iman Kaveh Kamran Masoud Meysam Mostafa Navid Nima Aref Yasin`),
  family: w(`Hosseini Mohammadi Ahmadi Karimi Moradi Rezaei Jafari Rahimi Hashemi Mousavi Ebrahimi Heydari Ghasemi Sadeghi Akbari Kazemi Rostami Soltani Najafi Bagheri Norouzi Shirazi Tehrani Esfahani Tabrizi Yazdani Zamani Nazari Salehi
    Amiri Abbasi Asadi Bahrami Darvishi Eskandari Fallah Ghorbani Habibi Jalali Khosravi Lotfi Maleki Nouri Parsa Ranjbar Safari Sharifi Taheri Yousefi Zare`),
};
const INDIAN: NamePool = {
  given: w(`Arjun Rahul Rohit Amit Vikram Anil Sunil Suresh Rajesh Manoj Sandeep Deepak Ajay Vijay Sanjay Nikhil Karan Aditya Akash Ankit Ashish Abhishek Gaurav Harish Kiran Lalit Mohit Naveen Pankaj Pranav Rakesh Ravi Sachin Saurabh Shubham
    Siddharth Varun Vishal Vivek Yash Dinesh Ganesh Jithin Rohan Sahil Tarun Uday Bikash Subhash Prasanth`),
  family: w(`Singh Kumar Sharma Das Roy Ghosh Bose Mondal Sarkar Nair Menon Pillai Thomas Mathew Fernandes DSouza Pereira Gomes Naik Desai Patil Jadhav Shinde Reddy Rao Naidu Gupta Verma Yadav Chauhan Rana Thapa Chettri Tamang Rai Gurung
    Bora Kalita Saikia Meitei Khan Ansari Sheikh Mishra Mukherjee Banerjee Chatterjee Dutta Paul Biswas`),
};
const THAI: NamePool = {
  given: w(`Somchai Anan Anucha Apichat Arthit Chaiwat Chanon Chatchai Decha Ekachai Jakkrit Kittisak Komsan Kritsada Manop Nattapong Narong Nattawut Nopadon Panupong Phanuwat Pichai Pongsakorn Prasert Rattana Sakda Sarawut Sittichai Somsak
    Supachai Surasak Suriya Tawan Teerapat Thanakorn Thanawat Theerathon Tossapol Veerapong Watchara Weerachai Wichai Wuttichai Yuttana Peerapat Kasem Krit Phuwadol Siwakorn Worapong`),
  family: w(`Saetang Chaiyasit Srisuk Wongsa Boonmee Thongchai Kaewmanee Phromma Rattanakorn Suksawat Chaichana Jaidee Kongkaew Intharat Boonsong Saelim Somboon Thongdee Srisai Panyawong Khamdee Chanthara Singthong Phonsawan Rungrueang
    Sukprasert Wattana Meesuk Promsiri Nakprasit Yodkaew Tangtong Bunyarit Chuenjai Laohakul Maneerat Norasing Pattanakul Siriwat Thepsut Kamolrat Klinhom Noikaew Phetcharat Sangthong Sornchai Suwannarat Tongchai Udomsak Wisetsri`),
};
const INDONESIAN: NamePool = {
  given: w(`Agus Budi Andi Bagus Bayu Dedi Dimas Eko Fajar Firman Galih Hendra Heri Ilham Imam Indra Irfan Joko Kurniawan Lukman Muhammad Nanda Rizky Rian Rudi Satria Taufik Wahyu Yanto Yoga Yudi Zainal Aditya Ahmad Aldi Angga Ari Arif
    Ferdi Gilang Hanif Iqbal Rendi Reza Rifki Ricky Septian Surya Tegar Yusuf`),
  family: w(`Santoso Wijaya Saputra Pratama Hidayat Setiawan Nugroho Susanto Wibowo Purnomo Kusuma Hartono Gunawan Suryadi Siregar Nasution Lubis Harahap Simanjuntak Sitorus Hutapea Situmorang Ramadhan Maulana Firmansyah Permana Prasetyo
    Suharto Mulyadi Haryanto Wahyudi Rahman Utomo Ardiansyah Kurnia Lestaluhu Rumbiak Wanggai Pattinama Sihombing Tambunan Purba Ginting Sembiring Mahendra Putra Suprapto Budiman Irawan Hasibuan`),
};
/** País com liga fora da América do Sul e das ligas da Europa que viram em junho. title: nome no jogo. wealth: estimativa nossa, como nos vizinhos. foreign: de onde vêm os estrangeiros. */
interface About { name: string; confederation: string; title: string; /** Da segunda divisão. */ second?: string; wealth: number; names: NamePool; foreign: readonly string[] }
const europe = (code: string, title: string, second?: string, foreign = ['DEN', 'NED', 'ENG', 'BRA']): About => ({ ...GUESTS[code]!, confederation: 'Europa', title, ...(second ? { second } : {}), foreign });
const ABOUT: Readonly<Record<string, About>> = {
  MEX: { name: 'México', confederation: 'América do Norte e Central', title: 'Liga MX', second: 'Liga de Expansión MX', wealth: .9, names: SPANISH, foreign: ['ARG', 'COL', 'URU', 'BRA'] },
  NOR: europe('NOR', 'Eliteserien da Noruega', 'OBOS-ligaen da Noruega'), SWE: europe('SWE', 'Allsvenskan da Suécia', 'Superettan da Suécia'),
  USA: { name: 'Estados Unidos', confederation: 'América do Norte e Central', title: 'Major League Soccer', wealth: 1.3, names: ENGLISH, foreign: ['BRA', 'ARG', 'MEX', 'ENG'] },
  KOR: { name: 'Coreia do Sul', confederation: 'Ásia', title: 'K League 1 da Coreia do Sul', second: 'K League 2 da Coreia do Sul', wealth: .5, names: KOREAN, foreign: ['BRA', 'CRO', 'COL'] },
  CHN: { name: 'China', confederation: 'Ásia', title: 'Super League da China', wealth: .7, names: CHINESE, foreign: ['BRA', 'POR', 'ARG'] },
  IRL: europe('IRL', 'Premier Division da Irlanda', 'First Division da Irlanda', ['ENG', 'SCO']), KAZ: europe('KAZ', 'Premier Liga do Cazaquistão', undefined, ['RUS', 'SRB', 'BRA']), FIN: europe('FIN', 'Jalkapalloliiga', 'Ykkösliiga'),
  ISL: europe('ISL', 'Besta deild', '1. deild da Islândia', ['DEN', 'NOR', 'SWE']), EST: europe('EST', 'Meistriliiga', 'Esiliiga', ['UKR', 'BRA']), LVA: europe('LVA', 'Virslīga', undefined, ['UKR', 'BRA', 'SRB']),
  GEO: europe('GEO', 'Erovnuli Liga', 'Erovnuli Liga 2', ['UKR', 'BRA']), BLR: europe('BLR', 'Premier Liga de Belarus', undefined, ['RUS', 'SRB']), FRO: europe('FRO', 'Premier Liga das Ilhas Faroé', '1. deild das Ilhas Faroé', ['DEN', 'SRB']),
  CAN: { name: 'Canadá', confederation: 'América do Norte e Central', title: 'Canadian Premier League', wealth: .35, names: { given: [...ENGLISH.given, ...FRENCH.given], family: [...ENGLISH.family, ...FRENCH.family] }, foreign: ['ENG', 'FRA', 'BRA'] },
};
/** As que atravessam o ano, com o nome da liga no regulamento. */
const FAR_ABOUT: Readonly<Record<string, Omit<About, 'title' | 'second'>>> = {
  JPN: { name: 'Japão', confederation: 'Ásia', wealth: .8, names: JAPANESE, foreign: ['BRA', 'KOR', 'BRA', 'ESP'] },
  KSA: { name: 'Arábia Saudita', confederation: 'Ásia', wealth: 1.8, names: GULF, foreign: ['BRA', 'POR', 'FRA', 'ESP', 'ARG'] },
  QAT: { name: 'Catar', confederation: 'Ásia', wealth: 1, names: GULF, foreign: ['BRA', 'ESP', 'FRA', 'ALG'] },
  UAE: { name: 'Emirados Árabes Unidos', confederation: 'Ásia', wealth: 1, names: GULF, foreign: ['BRA', 'ARG', 'MAR', 'POR'] },
  AUS: { name: 'Austrália', confederation: 'Ásia', wealth: .5, names: ENGLISH, foreign: ['ENG', 'JPN', 'BRA'] },
  EGY: { name: 'Egito', confederation: 'África', wealth: .5, names: EGYPTIAN, foreign: ['TUN', 'MAR'] },
  MAR: { name: 'Marrocos', confederation: 'África', wealth: .4, names: MAGHREB, foreign: ['FRA', 'TUN'] },
  RSA: { name: 'África do Sul', confederation: 'África', wealth: .5, names: SOUTH_AFRICAN, foreign: ['BRA', 'FRA'] },
  TUN: { name: 'Tunísia', confederation: 'África', wealth: .35, names: MAGHREB, foreign: ['ALG', 'FRA'] },
  ALG: { name: 'Argélia', confederation: 'África', wealth: .4, names: MAGHREB, foreign: ['TUN', 'FRA'] },
  IRN: { name: 'Irã', confederation: 'Ásia', wealth: .5, names: PERSIAN, foreign: ['BRA', 'POR', 'CRO'] },
  IND: { name: 'Índia', confederation: 'Ásia', wealth: .3, names: INDIAN, foreign: ['ESP', 'BRA', 'AUS'] },
  THA: { name: 'Tailândia', confederation: 'Ásia', wealth: .35, names: THAI, foreign: ['BRA', 'JPN', 'KOR'] },
  IDN: { name: 'Indonésia', confederation: 'Ásia', wealth: .4, names: INDONESIAN, foreign: ['BRA', 'POR', 'NED'] },
};
export const FAR = regulations.WORLD_AUTUMN.map((n) => ({ ...FAR_ABOUT[n.code]!, ...n, title: n.first.name, results: resultsOf(n.code), cups: cupsOf(n.code) }));
/** Estado ou província dos clubes da MLS: diz a divisão e a conferência de cada um. */
export const MLS_STATE: Readonly<Record<string, string>> = { 'cf-montreal': 'QC', 'new-england-revolution': 'MA', 'new-york-city-fc': 'NY', 'new-york-red-bulls': 'NJ', 'philadelphia-union': 'PA', 'toronto-fc': 'ON', 'atlanta-united-fc': 'GA', 'charlotte-fc': 'NC', 'd-c-united': 'DC', 'inter-miami-cf': 'FL', 'orlando-city-sc': 'FL', 'nashville-sc': 'TN', 'chicago-fire-fc': 'IL', 'fc-cincinnati': 'OH', 'columbus-crew': 'OH', 'sporting-kansas-city': 'MO', 'st-louis-city-sc': 'MO', 'minnesota-united-fc': 'MN', 'austin-fc': 'TX', 'fc-dallas': 'TX', 'houston-dynamo-fc': 'TX', 'los-angeles-fc': 'CAS', 'la-galaxy': 'CAS', 'san-diego-fc': 'CAS', 'colorado-rapids': 'CO', 'portland-timbers': 'OR', 'real-salt-lake': 'UT', 'seattle-sounders-fc': 'WA', 'san-jose-earthquakes': 'CAN', 'vancouver-whitecaps-fc': 'BC' };
/** A primeira divisão desses países, com clubes do catálogo e elencos inventados. */
const PLAYED: readonly regulations.CalendarLeague[] = [...regulations.WORLD_CALENDAR, { code: 'USA', league: regulations.MLS_SPRINT }];
export const WORLD = PLAYED.map((n) => ({ ...n, ...ABOUT[n.code]!, secondTitle: ABOUT[n.code]!.second, second: n.second }));
