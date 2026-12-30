import type { NamePool } from './names.ts';
import { DUTCH, ENGLISH, FRENCH } from './real-europe.ts';
import { SPANISH } from './real-neighbours.ts';

const w = (s: string): string[] => s.trim().split(/\s+/);
const pool = (given: string, family: string): NamePool => ({ given: w(given), family: w(family) });
const both = (...pools: NamePool[]): NamePool => ({ given: pools.flatMap((p) => p.given), family: pools.flatMap((p) => p.family) });
/** Nomes de família de um lugar com prenomes de outra língua, como é comum onde o prenome é francês, inglês ou português. */
const local = (given: NamePool, own: NamePool): NamePool => ({ given: [...given.given, ...own.given], family: own.family });

const SAHEL = pool(`Mamadou Moussa Ibrahima Ousmane Abdoulaye Amadou Cheikh Modibo Boubacar Seydou Souleymane Adama Issa Oumar Lamine Bakary Drissa Youssouf Aliou Idrissa Salif Hamidou`,
  `Traoré Diallo Coulibaly Keïta Diarra Sissoko Camara Touré Konaté Sangaré Doumbia Cissé Sylla Bah Barry Baldé Sow Kanté Dembélé Fofana Dabo Koné Maïga Sidibé`);
const SENEGALESE = pool(`Mamadou Cheikh Ibrahima Ousmane Pape Moussa Abdou Modou Aliou Lamine Babacar Serigne Assane Malick Alioune Khadim Saliou Habib`,
  `Ndiaye Diop Fall Diouf Sarr Faye Gueye Sow Ba Diallo Cissé Mbaye Seck Ndour Thiam Sy Kane Niang Sène Diagne Dieng Mendy Gomis Badji`);
const BURKINABE = pool(`Issoufou Abdoul Adama Moussa Boureima Hamidou Souleymane Ibrahim Ousmane Salif Rasmané Idrissa Lassina Yacouba Seydou Cédric Hervé Stéphane`,
  `Ouédraogo Sawadogo Kaboré Traoré Zongo Compaoré Ouattara Kiendrébéogo Nikiéma Kafando Ilboudo Sanou Zoungrana Koné Bancé Nacoulma Tiendrébéogo Yaméogo Dabiré`);
const IVORIAN = pool(`Yao Kouassi Koffi Kouadio Serge Didier Franck Jean Seko Ibrahim Cheick Arsène Wilfried Christian Hervé Ismaël Emmanuel Constant`,
  `Kouassi Kouamé Koffi Yao Konan Kouadio Kouakou Traoré Koné Touré Ouattara Coulibaly Bamba Gbagbo Zadi Gnagnon Diomandé Doumbia Boli Tiéné Dago Gohi`);
const GULF_OF_GUINEA = pool(`Koffi Kossi Komlan Kodjo Yao Mensah Rodrigue Romaric Fabrice Sessi Olivier Marcel Mathieu Jacques Serge Cédric Ghislain Euloge`,
  `Adjovi Hounkpatin Dossou Agossa Houngbédji Sossa Akpovi Mensah Lawson Amégan Agbéko Koffi Ayité Adébayor Dogbé Attiogbé Kponton Tchalla Bocco Adéoti Zinsou Gnonlonfoun`);
const GHANAIAN = pool(`Kwame Kofi Kwasi Kwabena Yaw Kojo Kwaku Emmanuel Samuel Daniel Isaac Ebenezer Richmond Felix Prince Joseph Abdul Ibrahim Mohammed Benjamin`,
  `Mensah Owusu Boateng Asante Appiah Osei Agyeman Addo Amoah Asamoah Antwi Ofori Badu Acheampong Annan Opoku Frimpong Sarpong Adjei Quaye Lamptey Tetteh Issahaku`);
const NIGERIAN = pool(`Chukwuemeka Emeka Chinedu Ifeanyi Obinna Kelechi Uche Oluwaseun Tunde Segun Babatunde Ayodele Kayode Musa Ahmed Ibrahim Sani Samuel Victor Emmanuel Sunday Godwin`,
  `Okafor Okonkwo Eze Nwosu Obi Chukwu Okeke Adeyemi Adebayo Ogunleye Oladipo Balogun Afolabi Akinola Musa Bello Abubakar Yusuf Lawal Etim Okoro Ibe Onuoha Igwe`);
const NIGERIEN = pool(`Moussa Issoufou Abdoul Mahamadou Ibrahim Oumarou Amadou Souley Harouna Boubacar Seybou Moutari Ali Hassane Soumaïla Idrissa`, `Issoufou Mahamane Harouna Oumarou Garba Maman Abdou Boubacar Seyni Amadou Moussa Saley Hamidou Tahirou Adamou Hassane Idé Souley Alzouma Dan`);
const CAMEROONIAN = pool(`Jean Pierre Paul Samuel Emmanuel Christian Patrick Serge Alain Georges Joseph Martin Vincent Stéphane Hervé Arnaud Landry Cédric Fabrice Rodrigue Yannick`,
  `Mbarga Ngono Essomba Atangana Manga Mballa Nkoulou Nana Tchamba Fotso Kamga Kamdem Tchoupo Njoya Mbia Eto Abena Owona Ndongo Bikoro Ebogo Tabi Fouda Nguetsop`);
const CONGOLESE = pool(`Jean Christian Joseph Pascal Emmanuel Dieumerci Bienvenu Prince Junior Patrick Joël Rodrigue Gédéon Exaucé Serge Alain Blaise Olivier Papy Jonathan`,
  `Ilunga Kabongo Mukendi Tshibangu Kalala Kasongo Ngoma Mulumba Kanda Nsimba Massamba Loemba Samba Malonga Mabika Mpiana Tshimanga Kazadi Ngalula Banza Mwamba Lubamba Milandou Moukala`);
const GABONESE = pool(`Jean Paul Martin Christian Thierry Olivier Franck Junior Serge Alain Hervé Michel Patrick Joseph Steeve Rodrigue Wilfried`, `Ndong Obame Nguema Mba Ondo Obiang Moussavou Koumba Nzamba Biyogho Essono Mintsa Allogho Mabika Mouyabi Nzoghe Bekale Mihindou Boussougou Ndoutoume`);
const SWAHILI = pool(`Juma Hassan Salim Ramadhani Said Omary Hamisi Abdallah Bakari Mohamed Shaaban Joseph Emmanuel John Peter Daudi Jonas Issa Rashidi Athumani`,
  `Mushi Massawe Kimaro Lyimo Mrema Mollel Mwakalinga Mwakasege Komba Ngonyani Haule Mapunda Shayo Swai Temu Urio Mtui Kessy Mbwana Mwinyi`);
const KENYAN = pool(`Brian Kevin Dennis Victor Eric Collins Joseph Paul Peter Samuel James George Francis David Stephen Daniel Martin Geoffrey Vincent Anthony`,
  `Otieno Ochieng Odhiambo Omondi Onyango Owino Kamau Mwangi Njoroge Kariuki Wanjala Wafula Barasa Kipchirchir Kiprop Cheruiyot Mutua Musyoka Okumu Juma Achieng Kiptoo`);
const UGANDAN = pool(`Joseph Isaac Moses Ibrahim Ronald Derrick Hassan Godfrey Tony Robert Patrick Henry Andrew Simon Charles Richard Ivan Brian`,
  `Okello Mugisha Kizito Ssemakula Kato Wasswa Lubega Mutebi Ssekandi Kayongo Mukasa Ochan Opio Okot Byaruhanga Tumusiime Kiggundu Nsubuga Kyambadde Waiswa Mawejje Onyango`);
const GREAT_LAKES = pool(`Jean Claude Eric Olivier Emmanuel Patrick Bienvenue Fidèle Thierry Innocent Yannick Abdul Hakizimana Dieudonné Pascal Fabrice Christophe Saidi Gaël`,
  `Niyonzima Habimana Nshimirimana Ndayishimiye Uwimana Hakizimana Mugisha Nkurunziza Bizimana Iradukunda Manishimwe Ndikumana Nduwimana Mugiraneza Tuyisenge Kagame Rutanga Sibomana Nizeyimana Byiringiro`);
const ETHIOPIAN = pool(`Abebe Getaneh Dawit Yared Bereket Tesfaye Mulugeta Samuel Henok Biniam Natnael Yohannes Tekle Amanuel Robel Kidane Mikael Yonas Filmon Temesgen`,
  `Bekele Kebede Tesfaye Haile Tadesse Girma Alemu Worku Desta Mekonnen Gebre Assefa Negash Tekle Berhane Habte Ghebre Weldu Tewolde Abraha Mengistu Solomon`);
const SOMALI = pool(`Abdi Mohamed Ahmed Hassan Ali Omar Farah Yusuf Ibrahim Abdullahi Mahad Said Liban Mustafa Osman Ismail Khalid Nur`, `Hassan Ali Mohamud Abdi Farah Warsame Hussein Jama Osman Aden Isse Gedi Shire Dirie Nur Abdullahi Barre Elmi Guled Roble`);
const SUDANESE = pool(`Mohamed Ahmed Abdelrahman Osman Mustafa Saif Muhannad Ramadan Bakri Amir Salah Nasr Yasir Walid Khalid Omer Faris Athar`, `Abdelrahman Osman Bashir Hassan Tahir Elamin Mahjoub Idris Khamis Abdalla Hamid Agab Elhadi Musa Adam Yousif Eltayeb Siddig Babiker Salih`);
const SOUTH_SUDANESE = pool(`Peter James John Emmanuel Dominic Jackson Deng Majok Garang Manyang Tito Joseph Samuel David Simon Kon Wani`, `Deng Garang Machar Majok Lual Akol Chol Mabior Kuol Wani Lado Malual Ajak Atak Bol Dut Ring Maker Riek Tong`);
const LIBYAN = pool(`Mohamed Ahmed Ali Omar Khaled Salem Mahmoud Ibrahim Youssef Mustafa Abdullah Hassan Tarek Nasser Walid Osama`, `Al-Mabrouk Al-Taher Al-Shaibani Al-Tarhouni Al-Masrati Al-Zawi Al-Badri Al-Maghrabi Al-Amari Al-Obeidi Al-Senussi Al-Gharyani Al-Misrati Al-Werfalli Al-Barasi Al-Kilani Ben-Ali Bin-Omran`);
const SOUTHERN = pool(`Tendai Tinashe Blessing Kennedy Gerald Peter Joseph Brian Justin Moses Emmanuel Charles Isaac Simon Thomas Andrew Lameck Evans Chanda Mabvuto`,
  `Banda Phiri Mwale Tembo Zulu Mumba Chirwa Sakala Mwansa Lungu Moyo Ncube Sibanda Ndlovu Nyoni Dube Mhango Kaonga Chisale Gondwe Nyirenda Msiska Chanda Chikwanha`);
const TSWANA = pool(`Kabelo Thabo Tumisang Mothusi Lebogang Thatayaone Onkabetse Segolame Gilbert Mogakolodi Kagiso Tebogo Letsile Katlego Tshepo Lerato Sera Motebang`, `Molefe Mokoena Kgosi Sebina Ditsele Ngele Moatlhaping Letsholathebe Mohlomi Kerekang Seleka Seakanyeng Khumalo Tau Ramatlapeng Motaung Makhele Lebokollane Potsane`);
const NAMIBIAN = pool(`Johannes Petrus Hendrik Simon Martin Paulus Andreas Jacob Elias Immanuel Thomas Frans Josef Erastus Lukas Gideon`, `Shikongo Nangolo Amutenya Shilongo Haimbodi Nghipandulwa Hamutenya Iipinge Kandjii Tjipueja Uugwanga Shipanga Goagoseb Garoëb Haufiku Nekongo Angula Kapofi`);
const LUSO_AFRICAN = pool(`João Pedro Manuel António José Carlos Mário Hélder Nuno Ricardo Edson Gelson Kevin Bruno Domingos Francisco Paulo Reinaldo Jorge Steven`, `Gomes Mendes Lopes Tavares Fernandes Semedo Monteiro Andrade Varela Cardoso Correia Sá Baldé Djaló Embaló Mané Sanhá Domingos Neto Chissano Macuácua Mondlane Sitoe Tembe Miquissone`);
const ANGOLAN = pool(`João Manuel António José Domingos Francisco Mateus Paulo Osvaldo Pedro Miguel Sebastião Adão Carlos Nelson Augusto Edmilson`, `Domingos Manuel António Francisco Gaspar Neto Quintas Cabaça Kalunga Tchissola Buatu Carneiro Miguel Luvumbo Dala Benson Sebastião Kiala Panzo`);
const COMORIAN = pool(`Said Ahmed Ibrahim Mohamed Ali Salim Yacine Omar Hassane Abdou Moussa Daoud Nassim Karim Soulaïmana Mahamoud`, `Abdallah Said Mohamed Ahamada Boina Attoumane Soilihi Mdahoma Bourhane Mmadi Combo Msaidié Ibouroi Hamadi Djaffar Houmadi`);
const MALAGASY = pool(`Andry Hery Lalaina Jean Tojo Mamy Rado Nirina Fidy Tsiry Solofo Toky Mahefa Haja Zo Miora Faly`, `Rakoto Rabe Razafindrakoto Rasoanaivo Randrianarisoa Rakotondrabe Ratsimba Rakotomalala Andrianjafy Ramanantsoa Rajaonarison Razanakoto Rakotoarisoa Raharison Andriamanana`);
const LIBERIAN = pool(`Emmanuel Samuel Mark Terrence Oscar Peter William Kpah Marcus Sam Allen Mohammed Alhaji Musa Kei Augustus Steven Umaru`, `Kamara Sesay Koroma Bangura Conteh Kargbo Turay Johnson Doe Weah Dolo Kollie Toe Sherman Tisdell Wilson Pewee Dorley Mansaray Bundu`);
const GUINEAN_SPANISH = pool(`José Juan Antonio Manuel Miguel Francisco Ángel Luis Rafael Santiago Vicente Tomás Ramón Alberto Pedro Lucas`, `Obiang Owono Ndong Asue Mangue Nchama Ondo Nguema Esono Mba Ela Abeso Oyono Micha Bacale Mitogo Nsue Eyene`);
const JAMAICAN = pool(`Andre Jamal Omar Junior Devon Dexter Richard Ricardo Christopher Mark Kemar Marlon Jermaine Shawn Nicholas Damian Tyrone Oshane Rohan Craig`, `Campbell Brown Williams Smith Reid Powell Lowe Bailey Lembikisa Palmer Morrison Grant Gordon Clarke Francis Johnson Thompson Walker Blake Bennett Allen`);
const EAST_CARIBBEAN = pool(`Kevin Jamal Stephen Daniel Kyle Andre Akeem Nicholas Marcus Jason Anthony Kerwin Shane Michael Curtis Dexter Sheldon Kareem Terrence Darren`, `Joseph Charles Alexander Jones Williams James Phillip Garcia Mohammed Hyland Moore Edwards Stewart Glasgow Persad Singh Browne Cato Anderson Francis Lewis Henry`);
const HAITIAN = pool(`Jean Pierre Jacques Joseph Emmanuel Wilner Jude Reginald Stanley Ronald Fritz Evens Widner Peterson Kervens James Samuel`, `Pierre Louis Joseph Charles Étienne Saint-Fleur Desir Antoine Casimir François Michel Jean-Baptiste Baptiste Augustin Célestin Dorval Estimé Fleurant Germain Noël Philippe Toussaint`);
const DUTCH_CARIBBEAN = pool(`Jason Kevin Ruben Marlon Michael Jonathan Randy Raymond Richard Edwin Rudy Quincy Jeffrey Dion Gregory Ryan`, `Martina Maria Croes Kelly Tromp Wever Sambo Isenia Rosalia Hernandez Maduro Winklaar Pieters Koolman Geerman Dijkhoff Thode Werleman Semeleer Martis`);

/**
 * Nomes comuns, só para atletas inventados de seleções com poucos atletas no jogo. São famílias e prenomes frequentes de cada região, sem ligação com nenhuma pessoa;
 * países vizinhos dividem a mesma lista, o que simplifica a vida real.
 */
const LEVANT = pool(`Ahmad Mohammad Omar Khaled Yousef Mahmoud Ali Hassan Hussein Ibrahim Amjad Rami Bilal Tariq Samer Anas Yazan Laith Moayad Oday`,
  `Al-Khatib Al-Masri Haddad Khalil Hamdan Saleh Darwish Qasem Shaheen Mansour Awad Najjar Zaidan Barakat Issa Al-Ahmad Al-Omari Suleiman Odeh Hijazi`);
const GULF = pool(`Abdullah Mohammed Ahmed Ali Salem Khalid Fahad Nasser Saud Hamad Yousef Jassim Rashid Faisal Bader Sultan Majid Hussain Talal Waleed`,
  `Al-Harthi Al-Rashidi Al-Balushi Al-Enezi Al-Ajmi Al-Mutairi Al-Shammari Al-Kindi Al-Hinai Al-Dosari Al-Khaldi Al-Saadi Al-Farsi Al-Habsi Al-Azmi Al-Zaabi Al-Maamari Al-Ansari`);
const YEMENI = pool(`Abdulrahman Mohammed Ahmed Ali Omar Nasser Hamza Salem Emad Abdullah Ramzi Osama Haitham Waleed Anwar Mansour`, `Al-Sanaani Al-Hakimi Al-Maqtari Al-Yafei Al-Adani Al-Qadasi Al-Hamdani Al-Wesabi Al-Kaf Bin-Shamlan Al-Amri Al-Zubairi Al-Raimi Al-Awlaki`);
const IRAQI = pool(`Ali Hussein Ahmed Mustafa Hassan Karrar Sajjad Abbas Mohammed Amjad Haidar Saad Zaid Mahdi Yasser Alaa`, `Al-Jubouri Al-Dulaimi Al-Saadi Al-Zubaidi Kadhim Jabbar Hashim Al-Tamimi Al-Obaidi Al-Maliki Salman Al-Bayati Khudair Al-Janabi Abdulzahra Al-Rubaie`);
const IRANIAN = pool(`Ali Mohammad Reza Hossein Mehdi Amir Hamed Saeed Milad Omid Farhad Behnam Arash Kaveh Navid Siavash Majid Shahin`, `Ahmadi Karimi Hosseini Rezaei Moradi Jafari Rahimi Sadeghi Kazemi Ebrahimi Akbari Norouzi Heidari Bagheri Ghasemi Yousefi Shirazi Tabrizi`);
const UZBEK = pool(`Jasur Sardor Otabek Bobur Sherzod Farrukh Ulugbek Dilshod Aziz Jamshid Rustam Sanjar Timur Bekzod Doniyor Shohruh`, `Karimov Rakhimov Yusupov Ismoilov Tursunov Nazarov Umarov Saidov Mirzaev Khasanov Kadirov Abdullaev Sobirov Juraev Normatov Ergashev`);
const TAJIK = pool(`Rustam Farrukh Daler Bakhtiyor Manuchehr Shervoni Parviz Komron Alisher Sorbon Zafar Ehson Nuriddin Akhtam Jahongir`, `Rahmonov Sharipov Nazarov Saidov Karimov Safarov Davlatov Boboev Kholov Rajabov Hakimov Mirzoev Yusufov Gulov Odinaev`);
const KYRGYZ = pool(`Azamat Bakyt Nurlan Ulan Almaz Ermek Kairat Tilek Mirlan Aibek Erlan Daniyar Maksat Adilet Bekzhan`, `Asanov Mamatov Toktogulov Abdykadyrov Kasymov Osmonov Sydykov Beishenov Isakov Turdubaev Jumabaev Kadyrov Bakirov Satybaldiev Omurbekov`);
const CHINESE = pool(`Wei Jun Hao Lei Tao Peng Bo Yang Chao Ming Qiang Kai Long Jie Bin Xiang Yu Zhen`, `Wang Li Zhang Liu Chen Yang Huang Zhao Zhou Xu Sun Ma Zhu Hu Guo Lin He Gao Luo Song`);
const NORTH_KOREAN = pool(`Chol-Min Song-Il Kwang-Ho Myong-Jin Jin-Hyok Yong-Chol Il-Nam Kum-Song Tae-Hyon Hyon-U Nam-Chol Chung-Il Un-Chol Se-Ung`, `Kim Ri Pak Choe Jong Kang Jo Yun Jang Rim Han O So Sin Kwon Hwang An Ryu`);
const VIETNAMESE = pool(`Văn-Hùng Đức-Anh Minh-Tuấn Quốc-Bảo Văn-Nam Thanh-Tùng Hữu-Phước Ngọc-Sơn Tuấn-Kiệt Xuân-Trường Hoàng-Long Đình-Khôi Văn-Dũng Trung-Hiếu Công-Thành`, `Nguyễn Trần Lê Phạm Hoàng Huỳnh Phan Vũ Võ Đặng Bùi Đỗ Hồ Ngô Dương Lý`);
const THAI = pool(`Somchai Anan Kittisak Nattapong Wichai Prasert Chatchai Thanawat Surachai Pongsakorn Kritsada Worawut Apichat Thitipong Sarawut Narong`, `Saetang Srisuk Boonmee Chaiyasit Thongdee Rattanakorn Wongsakul Suwannarat Phromma Kaewmanee Jantarat Intarat Panyasuk Charoensuk Ruangrit Khamsing`);
const INDONESIAN = pool(`Agus Budi Dedi Eko Fajar Hendra Irfan Joko Rizky Rudi Slamet Taufik Wahyu Yusuf Andi Bayu Dimas Ilham`, `Santoso Wijaya Saputra Hidayat Pratama Kurniawan Setiawan Nugroho Susanto Gunawan Siregar Nasution Simanjuntak Lubis Wibowo Hakim Ramadhan Maulana`);
const SINGAPOREAN = pool(`Daniel Jason Marcus Wei-Ming Jun-Jie Farhan Hafiz Irwan Faris Zulkifli Ryan Adam Kumar Ravi Nicholas Shahril`, `Tan Lim Lee Ng Ong Goh Chua Koh Rahman Ismail Osman Hassan Teo Yeo Rajan Salleh Ahmad Sim`);
const MALAY = pool(`Ahmad Farid Hafiz Azlan Faizal Syafiq Amirul Zulhelmi Nazmi Hakim Shahrul Irfan Khairul Ridzuan Danial Azim`, `Abdullah Ismail Rahman Hassan Ibrahim Osman Yusof Othman Salleh Zakaria Bakar Hamid Razak Mansor Jaafar Sulaiman`);
const FILIPINO = pool(`Jose Juan Mark John Paolo Miguel Carlo Christian Angelo Joshua Ryan Patrick Daniel Marco Luis Jerome`, `Santos Reyes Cruz Bautista Garcia Mendoza Torres Castillo Villanueva Ramos Aquino Navarro Salazar Mercado Dizon Pascual`);
const INDIAN = pool(`Rahul Amit Arjun Vikram Anil Sandeep Rohit Suresh Manish Deepak Nikhil Ajay Kiran Naveen Sanjay Rakesh Ashish Vivek`, `Singh Kumar Sharma Das Nair Pillai Roy Ghosh Fernandes Menon Thapa Yadav Reddy Joshi Mishra Dutta Khan Patil`);
const TURKMEN = pool(`Myrat Serdar Merdan Arslan Begench Dovlet Maksat Rahym Kerim Batyr Guvanch Azat Yhlas Resul`, `Annayev Orazov Berdiyev Hojayev Atayev Nuryyev Garayev Saparov Durdyyev Ovezov Gurbanov Charyyev Mammedov Amanov`);
const CANTONESE = pool(`Chun-Ho Ka-Ming Wai-Man Chi-Kin Tsz-Ho Ho-Yin Kwok-Wai Man-Kit Siu-Ming Wing-Hong Yiu-Fai Hoi-Lam Kin-Pong Lok-Hei`, `Chan Wong Cheung Leung Lau Ho Lam Yeung Ng Tsang Kwok Fung Tang Yip Mak Chow`);
const TAIWANESE = pool(`Chih-Ming Chun-Chieh Wei-Lun Po-Han Yu-Hsuan Kuan-Yu Chia-Hao Ming-Hsien Tsung-Han Cheng-En Yi-Chun Hung-Wei Shao-Yu Jun-Wei`, `Chen Lin Huang Chang Wu Tsai Yang Hsu Cheng Hsieh Kuo Hung Chiu Tseng Liao Lai`);
const BURMESE = pool(`Aung Kyaw Zaw Min Htet Thura Naing Ye Wai Nyi Phyo Hein Sithu Lwin`, `Ko Oo Htun Win Tun Lin Myint Hlaing Soe Thant Moe Naing Aung Zin`);
const AFGHAN = pool(`Ahmad Farhad Omid Najib Hamid Zubair Mustafa Noor Faisal Haroon Milad Jawad Rahmat Sayed`, `Ahmadi Noori Rahimi Karimi Azizi Popal Sharifi Haidari Amiri Safi Stanikzai Hashimi Yousufi Nazari`);
const MALDIVIAN = pool(`Ibrahim Ahmed Mohamed Ali Hassan Hussain Ismail Adam Nashid Hamza Samooh Naiz Easa Imran`, `Rasheed Waheed Shareef Naseer Ibrahim Didi Saeed Fathuhy Zahir Shafeeq Nasheed Abdulla Latheef Moosa`);
const KHMER = pool(`Sokha Vibol Dara Chanthy Rithy Visal Sovann Piseth Bora Kosal Samnang Makara Ratanak Phearom`, `Chea Sok Heng Chhun Kim Prak Keo Sam Ouk Mao Nhem Sar Touch Yim`);
const NEPALI = pool(`Bikash Suman Rajesh Anil Bimal Ram Sujan Nabin Prakash Dipesh Santosh Kiran Rabin Suraj`, `Gurung Tamang Shrestha Rai Magar Thapa Lama Karki Adhikari Limbu Basnet Khadka Chaudhary Bhandari`);
const BENGALI = pool(`Rakib Shakil Sohel Mamun Rafiq Jahid Tariq Faisal Mehedi Ibrahim Arif Sabbir Rubel Nayeem`, `Hossain Islam Rahman Ahmed Khan Miah Uddin Hasan Sarkar Chowdhury Mollah Talukder Biswas Akter`);
const SRI_LANKAN = pool(`Nuwan Chamara Dilshan Kasun Sajith Asela Mohamed Ruwan Lahiru Dinesh Suresh Roshan Ashan Pradeep`, `Perera Fernando Silva Jayawardena Bandara Rajapaksha Dissanayake Gunawardena Kumara Fazal Rizwan Mendis Weerasinghe Herath`);
const LAO = pool(`Somsack Khamla Bounmy Phonesavanh Vilay Anousone Soukphachan Khonesavanh Sengdao Thipphachanh Kaysone Latthasay Phithack Bounthavy`, `Phommachanh Sayavong Vongsa Souvannaphoum Inthavong Keomany Chanthavong Phimmasone Xaysana Douangmala Sisouk Luangrath Khamvongsa Bouapha`);
const MONGOLIAN = pool(`Bat-Erdene Ganbold Tömör Munkh-Orgil Naranbold Tsend-Ayush Batbayar Oyunbat Ganzorig Enkhbold Temuulen Dölgöön Baljinnyam Gantogtokh`, `Batsükh Ganbaatar Dorj Sükhbat Tserendorj Purevdorj Altangerel Erdenebat Lkhagva Nyamdorj Otgonbayar Enkhtuya Chuluun Bold`);
const BHUTANESE = pool(`Tshering Karma Sonam Pema Kinley Ugyen Jigme Dorji Chencho Tenzin Nima Lungtok Phuntsho Yeshi`, `Wangchuk Dorji Tshering Wangdi Norbu Gyeltshen Penjor Tobgay Namgyel Dendup Rinzin Lhendup Tenzin Zangpo`);
const PAKISTANI = pool(`Ali Usman Bilal Hamza Adnan Faisal Imran Kamran Zain Shahid Waqas Asad Junaid Tariq`, `Khan Ahmed Butt Malik Iqbal Hussain Shah Baloch Akram Riaz Mehmood Javed Bashir Rehman`);
const TIMORESE = pool(`João José Domingos Paulo Agostinho Filomeno Osório Elias Nataniel Rufino Januário Mário Filipe António`, `da-Costa Soares Pereira Ximenes Gusmão Belo Amaral Guterres da-Cruz Freitas Sarmento Martins Araújo Tilman`);
const GUAMANIAN = pool(`Jason Ryan Travis Marcus Dylan Shane Ian Kyle John Mark Justin Devan Alexander Anthony`, `Cruz Santos Perez Camacho Guerrero Blas Taitano Quichocho Mendiola Borja Leon-Guerrero Aguon Duenas Salas`);
const SWAZI = pool(`Sibusiso Mandla Themba Sipho Bongani Mduduzi Musa Sifiso Nkosinathi Lindani Sabelo Mthunzi Wandile Banele`, `Dlamini Nkambule Simelane Mamba Shongwe Ndzinisa Magagula Matsebula Mavuso Tsabedze Hlophe Gamedze Kunene Maseko`);
const MAURITIAN = pool(`Jean Kevin Jonathan Fabrice Adrien Christopher Ashley Ravi Vikash Yannick Damien Emmanuel Jordan Dylan`, `Ramdin Joseph François Perticots Baptiste Louis Edouard Ramasamy Pierre Li Seechurn Nabab Gopaul Félicité`);
const SEYCHELLOIS = pool(`Jean Steve Dean Marcus Ryan Brandon Nigel Damien Gervais Trevor Alvin Carl Darrel Patrick`, `Hoareau Esparon Marie Rose Payet Labrosse Laporte Mathiot Bibi Esther Barra Henriette Camille Monthy`);
export const NATION_NAMES: Readonly<Record<string, NamePool>> = {
  SEN: SENEGALESE, GAM: SENEGALESE, MLI: SAHEL, GUI: SAHEL, MTN: both(SENEGALESE, SAHEL), BFA: BURKINABE, CIV: IVORIAN, BEN: GULF_OF_GUINEA, TOG: GULF_OF_GUINEA, GHA: GHANAIAN, NGA: NIGERIAN, NIG: NIGERIEN,
  CMR: CAMEROONIAN, CTA: both(CAMEROONIAN, CONGOLESE), CGO: CONGOLESE, COD: CONGOLESE, GAB: GABONESE, EQG: GUINEAN_SPANISH, TAN: SWAHILI, KEN: KENYAN, UGA: UGANDAN, RWA: GREAT_LAKES, BDI: GREAT_LAKES,
  CHA: SAHEL, DJI: SOMALI, STP: LUSO_AFRICAN, SWZ: SWAZI, MRI: MAURITIAN, SEY: SEYCHELLOIS, ETH: ETHIOPIAN, ERI: ETHIOPIAN, SOM: SOMALI, SDN: SUDANESE, SSD: SOUTH_SUDANESE, LBY: LIBYAN, ZAM: SOUTHERN, ZIM: SOUTHERN, MWI: SOUTHERN, BOT: TSWANA, LES: TSWANA, NAM: NAMIBIAN,
  ANG: ANGOLAN, MOZ: LUSO_AFRICAN, CPV: LUSO_AFRICAN, GNB: LUSO_AFRICAN, COM: COMORIAN, MAD: MALAGASY, LBR: LIBERIAN, SLE: LIBERIAN,
  PAN: SPANISH, CRC: SPANISH, HON: SPANISH, GUA: SPANISH, SLV: SPANISH, NCA: SPANISH, DOM: SPANISH, CUB: SPANISH, PUR: SPANISH, CAN: both(ENGLISH, FRENCH), JAM: JAMAICAN, TRI: EAST_CARIBBEAN, GUY: EAST_CARIBBEAN, LCA: EAST_CARIBBEAN, VIN: EAST_CARIBBEAN,
  JOR: LEVANT, SYR: LEVANT, PLE: LEVANT, OMA: GULF, KUW: GULF, BHR: GULF, YEM: YEMENI, IRQ: IRAQI, IRN: IRANIAN, UZB: UZBEK, TJK: TAJIK, KGZ: KYRGYZ, CHN: CHINESE, PRK: NORTH_KOREAN, VIE: VIETNAMESE, THA: THAI, IDN: INDONESIAN, SGP: SINGAPOREAN,
  LBN: LEVANT, MAS: MALAY, BRU: MALAY, PHI: FILIPINO, IND: INDIAN, TKM: TURKMEN, HKG: CANTONESE, MAC: CANTONESE, TPE: TAIWANESE, MYA: BURMESE, AFG: AFGHAN, MDV: MALDIVIAN, CAM: KHMER, NEP: NEPALI, BAN: BENGALI, SRI: SRI_LANKAN, LAO,
  MNG: MONGOLIAN, BHU: BHUTANESE, PAK: PAKISTANI, TLS: TIMORESE, GUM: GUAMANIAN,
  SKN: EAST_CARIBBEAN, ATG: EAST_CARIBBEAN, GRN: EAST_CARIBBEAN, BER: EAST_CARIBBEAN, BRB: EAST_CARIBBEAN, MSR: EAST_CARIBBEAN, BLZ: EAST_CARIBBEAN, DMA: EAST_CARIBBEAN, CAY: EAST_CARIBBEAN, TCA: EAST_CARIBBEAN, VIR: EAST_CARIBBEAN, BAH: EAST_CARIBBEAN, VGB: EAST_CARIBBEAN, AIA: EAST_CARIBBEAN,
  HAI: HAITIAN, GUF: local(FRENCH, HAITIAN), CUW: DUTCH_CARIBBEAN, ARU: DUTCH_CARIBBEAN, SUR: local(DUTCH, DUTCH_CARIBBEAN),
};
/** Países de fora da Europa que só têm seleção no jogo. */
export const FAR_NATIONS: Readonly<Record<string, { name: string; confederation: string }>> = Object.fromEntries([
  ...Object.entries({ UGA: 'Uganda', TOG: 'Togo', RWA: 'Ruanda', LBY: 'Líbia', BOT: 'Botsuana', MWI: 'Malaui', ETH: 'Etiópia', KEN: 'Quênia', LBR: 'Libéria', NAM: 'Namíbia', MAD: 'Madagascar', NIG: 'Níger', LES: 'Lesoto', SDN: 'Sudão', SLE: 'Serra Leoa', ERI: 'Eritreia', SOM: 'Somália', SSD: 'Sudão do Sul', CHA: 'Chade', DJI: 'Djibuti', STP: 'São Tomé e Príncipe', SWZ: 'Essuatíni', MRI: 'Maurício', SEY: 'Seicheles' })
    .map(([code, name]) => [code, { name, confederation: 'África' }]),
  ...Object.entries({ HON: 'Honduras', GUA: 'Guatemala', TRI: 'Trinidad e Tobago', SLV: 'El Salvador', GUF: 'Guiana Francesa', NCA: 'Nicarágua', PUR: 'Porto Rico', ARU: 'Aruba', CUB: 'Cuba', GUY: 'Guiana', VIN: 'São Vicente e Granadinas', LCA: 'Santa Lúcia' })
    .map(([code, name]) => [code, { name, confederation: 'América do Norte e Central' }]),
  ...Object.entries({ OMA: 'Omã', SYR: 'Síria', BHR: 'Bahrein', THA: 'Tailândia', CHN: 'China', PLE: 'Palestina', VIE: 'Vietnã', TJK: 'Tajiquistão', KGZ: 'Quirguistão', PRK: 'Coreia do Norte', KUW: 'Kuwait', SGP: 'Singapura', YEM: 'Iêmen' })
    .map(([code, name]) => [code, { name, confederation: 'Ásia' }]),
  ...Object.entries({ LBN: 'Líbano', MAS: 'Malásia', PHI: 'Filipinas', IND: 'Índia', TKM: 'Turcomenistão', HKG: 'Hong Kong', MYA: 'Mianmar', AFG: 'Afeganistão', MDV: 'Maldivas', CAM: 'Camboja', TPE: 'Taiwan', NEP: 'Nepal', BAN: 'Bangladesh', SRI: 'Sri Lanka', LAO: 'Laos', MNG: 'Mongólia', BHU: 'Butão', MAC: 'Macau', BRU: 'Brunei', PAK: 'Paquistão', TLS: 'Timor-Leste', GUM: 'Guam' })
    .map(([code, name]) => [code, { name, confederation: 'Ásia' }]),
  ...Object.entries({ SKN: 'São Cristóvão e Névis', ATG: 'Antígua e Barbuda', GRN: 'Granada', BER: 'Bermudas', BRB: 'Barbados', MSR: 'Montserrat', BLZ: 'Belize', DMA: 'Dominica', CAY: 'Ilhas Cayman', TCA: 'Ilhas Turcas e Caicos', VIR: 'Ilhas Virgens Americanas', BAH: 'Bahamas', VGB: 'Ilhas Virgens Britânicas', AIA: 'Anguila' })
    .map(([code, name]) => [code, { name, confederation: 'América do Norte e Central' }]),
]);
