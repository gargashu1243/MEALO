import type {
  AvailabilityStatus,
  CancelCutoffMode,
  CapacityMode,
  MenuCategory,
  MenuItemDoc,
  PreBookingType,
  PrepType,
} from '@/types/firestore';

export type MenuType = PrepType; // 'A' ready | 'B' fresh | 'C' batch | 'D' advance

export interface LocalMenuItem {
  id: string;
  name: string;
  nameHi: string;
  category: MenuCategory;
  price: number;
  veg: true;
  type: MenuType;
  preBooking: PreBookingType;
  batchSize: number | null;
  batchTime: number | null;
  buffer: number;
  cancelCutoff: number;
  status: 'available';
  imageUrl: string;
  description: string;
  descriptionHi: string;
  calories: number;
  imageKeyword: string;
  featured?: boolean;
}

export const MENU_ITEMS: LocalMenuItem[] = [
  {
    id: 'item-masala-dosa',
    name: 'Masala Dosa',
    nameHi: 'मसाला डोसा',
    category: 'South Indian',
    price: 60,
    veg: true,
    type: 'B',
    preBooking: 'optional',
    batchSize: 4,
    batchTime: 4,
    buffer: 5,
    cancelCutoff: 20,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/5560763/pexels-photo-5560763.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Crispy golden rice crepe stuffed with spiced potato masala, coconut chutney & sambar.',
    descriptionHi: 'आलू मसाला, नारियल चटनी और सांबर के साथ कुरकुरा मसाला डोसा।',
    calories: 380,
    imageKeyword: 'masala dosa',
    featured: true,
  },
  {
    id: 'item-plain-dosa',
    name: 'Plain Dosa',
    nameHi: 'प्लेन डोसा',
    category: 'South Indian',
    price: 45,
    veg: true,
    type: 'B',
    preBooking: 'optional',
    batchSize: 4,
    batchTime: 4,
    buffer: 5,
    cancelCutoff: 20,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/12392915/pexels-photo-12392915.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Light crisp classic South Indian dosa served hot with sambar and fresh chutneys.',
    descriptionHi: 'गरमागरम सांबर और ताज़ी चटनी के साथ हल्का कुरकुरा प्लेन डोसा।',
    calories: 270,
    imageKeyword: 'plain dosa',
  },
  {
    id: 'item-paneer-dosa',
    name: 'Paneer Dosa',
    nameHi: 'पनीर डोसा',
    category: 'South Indian',
    price: 80,
    veg: true,
    type: 'B',
    preBooking: 'optional',
    batchSize: 4,
    batchTime: 5,
    buffer: 5,
    cancelCutoff: 20,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/2474661/pexels-photo-2474661.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Golden roast dosa filled with grilled cottage cheese crumble, capsicum, and spices.',
    descriptionHi: 'मसालेदार पनीर और शिमला मिर्च की स्टफिंग वाला स्वादिष्ट पनीर डोसा।',
    calories: 440,
    imageKeyword: 'paneer dosa',
  },
  {
    id: 'item-idli-sambar-2-pc',
    name: 'Idli Sambar (2 pc)',
    nameHi: 'इडली सांबर (2 पीस)',
    category: 'South Indian',
    price: 40,
    veg: true,
    type: 'C',
    preBooking: 'optional',
    batchSize: 20,
    batchTime: 12,
    buffer: 5,
    cancelCutoff: 30,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/35514447/pexels-photo-35514447/free-photo-of-delicious-south-indian-idli-sambar-meal.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Two fluffy steamed rice-lentil cakes paired with piping hot sambar and coconut chutney.',
    descriptionHi: 'गरमागरम वेज सांबर और चटनी के साथ दो नरम भाप में पकी इडली।',
    calories: 240,
    imageKeyword: 'idli sambar',
  },
  {
    id: 'item-medu-vada-2-pc',
    name: 'Medu Vada (2 pc)',
    nameHi: 'मेदू वड़ा (2 पीस)',
    category: 'South Indian',
    price: 40,
    veg: true,
    type: 'C',
    preBooking: 'optional',
    batchSize: 12,
    batchTime: 8,
    buffer: 5,
    cancelCutoff: 30,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/38201889/pexels-photo-38201889/free-photo-of-traditional-indian-breakfast-on-banana-leaf.png?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Crispy urad dal fritters tempered with curry leaves and peppercorns, served with sambar.',
    descriptionHi: 'करी पत्ते और काली मिर्च के साथ कुरकुरे उड़द दाल के मेदू वड़े।',
    calories: 310,
    imageKeyword: 'medu vada',
  },
  {
    id: 'item-upma',
    name: 'Upma',
    nameHi: 'उपमा',
    category: 'South Indian',
    price: 30,
    veg: true,
    type: 'C',
    preBooking: 'optional',
    batchSize: 15,
    batchTime: 8,
    buffer: 5,
    cancelCutoff: 30,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/20408455/pexels-photo-20408455/free-photo-of-bowls-and-plate-with-food.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Warm roasted semolina cooked with mustard seeds, green peas, carrots, and cashews.',
    descriptionHi: 'राई, मटर, गाजर और भुने काजू के साथ स्वादिष्ट रवा उपमा।',
    calories: 250,
    imageKeyword: 'upma',
  },
  {
    id: 'item-poha',
    name: 'Poha',
    nameHi: 'पोहा',
    category: 'Breakfast',
    price: 25,
    veg: true,
    type: 'C',
    preBooking: 'optional',
    batchSize: 15,
    batchTime: 7,
    buffer: 5,
    cancelCutoff: 30,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/38860522/pexels-photo-38860522/free-photo-of-authentic-indian-poha-with-coconut-garnish.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Fluffy flattened rice tempered with curry leaves, peanuts, lemon juice, and crisp sev.',
    descriptionHi: 'मूंगफली, नींबू, करी पत्ता और सेव से सजा हल्का इंदौरी पोहा।',
    calories: 230,
    imageKeyword: 'poha',
  },
  {
    id: 'item-chole-bhature',
    name: 'Chole Bhature',
    nameHi: 'छोले भटूरे',
    category: 'Punjabi',
    price: 70,
    veg: true,
    type: 'C',
    preBooking: 'recommended',
    batchSize: 6,
    batchTime: 5,
    buffer: 10,
    cancelCutoff: 40,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/36388454/pexels-photo-36388454/free-photo-of-traditional-indian-plate-with-puri-and-chole.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Punjabi spiced chickpea curry served with two fluffy golden bhature and pickled onions.',
    descriptionHi: 'मसालेदार पंजाबी छोले और दो फूले हुए सुनहरे भटूरे, अचार व प्याज के साथ।',
    calories: 620,
    imageKeyword: 'chole bhature',
  },
  {
    id: 'item-aloo-paratha',
    name: 'Aloo Paratha',
    nameHi: 'आलू पराठा',
    category: 'Punjabi',
    price: 50,
    veg: true,
    type: 'B',
    preBooking: 'optional',
    batchSize: 4,
    batchTime: 5,
    buffer: 5,
    cancelCutoff: 20,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/39833402/pexels-photo-39833402/free-photo-of-stack-of-freshly-cooked-indian-parathas.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Whole-wheat griddle flatbread stuffed with spiced potato mash, curd, and mango pickle.',
    descriptionHi: 'ताज़े दही और अचार के साथ मसालेदार आलू से भरा गरमागरम पराठा।',
    calories: 390,
    imageKeyword: 'aloo paratha',
  },
  {
    id: 'item-pav-bhaji',
    name: 'Pav Bhaji',
    nameHi: 'पाव भाजी',
    category: 'Street Food',
    price: 60,
    veg: true,
    type: 'B',
    preBooking: 'optional',
    batchSize: 6,
    batchTime: 6,
    buffer: 5,
    cancelCutoff: 20,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/7625089/pexels-photo-7625089.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Buttered Mumbai spiced vegetable mash served hot with two toasted pav and lemon wedge.',
    descriptionHi: 'मक्खन से सिके दो पाव और नींबू-प्याज के साथ तीखी मुंबई स्टाइल भाजी।',
    calories: 480,
    imageKeyword: 'pav bhaji',
  },
  {
    id: 'item-veg-thali',
    name: 'Veg Thali',
    nameHi: 'वेज थाली',
    category: 'Meals',
    price: 90,
    veg: true,
    type: 'C',
    preBooking: 'recommended',
    batchSize: 10,
    batchTime: 6,
    buffer: 10,
    cancelCutoff: 45,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/29148133/pexels-photo-29148133/free-photo-of-traditional-indian-thali-meal-with-naan-bread.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Balanced campus platter with dal, seasonal sabzi, 3 rotis, steamed rice, salad & sweet.',
    descriptionHi: 'दाल, मौसमी सब्ज़ी, 3 रोटी, चावल, सलाद और मिठाई से सजी संपूर्ण वेज थाली।',
    calories: 680,
    imageKeyword: 'veg thali',
  },
  {
    id: 'item-rajma-chawal',
    name: 'Rajma Chawal',
    nameHi: 'राजमा चावल',
    category: 'Meals',
    price: 70,
    veg: true,
    type: 'C',
    preBooking: 'recommended',
    batchSize: 10,
    batchTime: 5,
    buffer: 10,
    cancelCutoff: 45,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/12737912/pexels-photo-12737912.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Slow-simmered Punjabi red kidney bean curry served over fragrant jeera basmati rice.',
    descriptionHi: 'खुशबूदार जीरा बासमती चावल के साथ गाढ़ा होम-स्टाइल पंजाबी राजमा।',
    calories: 520,
    imageKeyword: 'rajma chawal',
  },
  {
    id: 'item-kadhi-chawal',
    name: 'Kadhi Chawal',
    nameHi: 'कढ़ी चावल',
    category: 'Meals',
    price: 65,
    veg: true,
    type: 'C',
    preBooking: 'recommended',
    batchSize: 10,
    batchTime: 5,
    buffer: 10,
    cancelCutoff: 45,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/33643313/pexels-photo-33643313/free-photo-of-authentic-indian-dum-aloo-curry-in-traditional-bowl.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Tangy spiced yogurt-gram flour curry with soft pakoras over steaming basmati rice.',
    descriptionHi: 'नरम पकौड़ों वाली खट्टी-मीठी दही कढ़ी और गरम भाप वाले चावल।',
    calories: 490,
    imageKeyword: 'kadhi chawal',
  },
  {
    id: 'item-veg-biryani',
    name: 'Veg Biryani',
    nameHi: 'वेज बिरयानी',
    category: 'Meals',
    price: 100,
    veg: true,
    type: 'D',
    preBooking: 'required',
    batchSize: 30,
    batchTime: 45,
    buffer: 15,
    cancelCutoff: 120,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/36652961/pexels-photo-36652961.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Aromatic dum basmati biryani layered with saffron, mint, garden vegetables, and raita.',
    descriptionHi: 'रायता के साथ केसर, पुदीना और सब्ज़ियों से सजी दम वेज बिरयानी।',
    calories: 580,
    imageKeyword: 'veg biryani',
  },
  {
    id: 'item-paneer-combo-meal',
    name: 'Paneer Combo Meal',
    nameHi: 'पनीर कॉम्बो मील',
    category: 'Meals',
    price: 120,
    veg: true,
    type: 'D',
    preBooking: 'required',
    batchSize: 20,
    batchTime: 30,
    buffer: 15,
    cancelCutoff: 120,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/35041652/pexels-photo-35041652/free-photo-of-indian-curry-and-garnishes-flat-lay-on-white-background.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Rich paneer butter masala, dal makhani, 2 rotis, jeera pulao, and chilled raita combo.',
    descriptionHi: 'पनीर बटर मसाला, दाल मखनी, 2 रोटी, पुलाव और रायता का स्पेशल कॉम्बो।',
    calories: 720,
    imageKeyword: 'paneer thali',
  },
  {
    id: 'item-veg-sandwich',
    name: 'Veg Sandwich',
    nameHi: 'वेज सैंडविच',
    category: 'Snacks',
    price: 40,
    veg: true,
    type: 'B',
    preBooking: 'optional',
    batchSize: 4,
    batchTime: 5,
    buffer: 5,
    cancelCutoff: 20,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/11256670/pexels-photo-11256670.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Crisp cucumber, tomato, capsicum, and fresh green mint-coriander spread in soft bread.',
    descriptionHi: 'ताज़ी सब्ज़ियों और हरी पुदीना चटनी से बना क्लासिक वेज सैंडविच।',
    calories: 260,
    imageKeyword: 'veg sandwich',
  },
  {
    id: 'item-grilled-sandwich',
    name: 'Grilled Sandwich',
    nameHi: 'ग्रिल्ड सैंडविच',
    category: 'Snacks',
    price: 55,
    veg: true,
    type: 'B',
    preBooking: 'optional',
    batchSize: 4,
    batchTime: 6,
    buffer: 5,
    cancelCutoff: 20,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/1600711/pexels-photo-1600711.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Crispy toasted triple-layer cheese and mixed veggie sandwich with oregano and chutney.',
    descriptionHi: 'चीज़, सब्ज़ियों और हरी चटनी के साथ सुनहरा ग्रिल्ड सैंडविच।',
    calories: 360,
    imageKeyword: 'grilled sandwich',
  },
  {
    id: 'item-veg-maggi',
    name: 'Veg Maggi',
    nameHi: 'वेज मैगी',
    category: 'Snacks',
    price: 40,
    veg: true,
    type: 'B',
    preBooking: 'optional',
    batchSize: 4,
    batchTime: 6,
    buffer: 5,
    cancelCutoff: 20,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/5348719/pexels-photo-5348719.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Steaming hot masala noodles tossed with sweet corn, green peas, onions, and peppers.',
    descriptionHi: 'मटर, कॉर्न और ताज़ी सब्ज़ियों के साथ गरमागरम मसाला मैगी।',
    calories: 340,
    imageKeyword: 'veg noodles maggi',
  },
  {
    id: 'item-samosa',
    name: 'Samosa',
    nameHi: 'समोसा',
    category: 'Snacks',
    price: 15,
    veg: true,
    type: 'A',
    preBooking: 'no',
    batchSize: null,
    batchTime: null,
    buffer: 0,
    cancelCutoff: 0,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/37153389/pexels-photo-37153389.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Flaky golden pastry filled with cumin-spiced potato and peas, served with chutneys.',
    descriptionHi: 'खस्ता सुनहरे समोसे, इमली और पुदीने की चटनी के साथ।',
    calories: 210,
    imageKeyword: 'samosa',
  },
  {
    id: 'item-kachori',
    name: 'Kachori',
    nameHi: 'कचौड़ी',
    category: 'Snacks',
    price: 20,
    veg: true,
    type: 'A',
    preBooking: 'no',
    batchSize: null,
    batchTime: null,
    buffer: 0,
    cancelCutoff: 0,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/14477873/pexels-photo-14477873.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Crispy puffed spiced dal kachori served hot with tangy tamarind and mint chutney.',
    descriptionHi: 'मसालेदार दाल से भरी खस्ता कचौड़ी, खट्टी-मीठी चटनी के साथ।',
    calories: 230,
    imageKeyword: 'kachori snack',
  },
  {
    id: 'item-veg-burger',
    name: 'Veg Burger',
    nameHi: 'वेज बर्गर',
    category: 'Snacks',
    price: 50,
    veg: true,
    type: 'B',
    preBooking: 'optional',
    batchSize: 4,
    batchTime: 5,
    buffer: 5,
    cancelCutoff: 20,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/40690540/pexels-photo-40690540.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Crispy herb-potato patty in a toasted sesame bun with fresh lettuce, tomato & mayo.',
    descriptionHi: 'कुरकुरी वेज टिक्की, सलाद पत्ता और क्रीमी सॉस के साथ ताज़ा वेज बर्गर।',
    calories: 410,
    imageKeyword: 'veg burger',
  },
  {
    id: 'item-french-fries',
    name: 'French Fries',
    nameHi: 'फ्रेंच फ्राइज़',
    category: 'Snacks',
    price: 45,
    veg: true,
    type: 'B',
    preBooking: 'optional',
    batchSize: 6,
    batchTime: 5,
    buffer: 5,
    cancelCutoff: 20,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/5488051/pexels-photo-5488051.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Golden crisp potato batons lightly tossed with sea salt and mild campus masala.',
    descriptionHi: 'हल्के नमक और मसाले के साथ सुनहरे कुरकुरे फ्रेंच फ्राइज़।',
    calories: 320,
    imageKeyword: 'french fries',
  },
  {
    id: 'item-tea-chai',
    name: 'Tea (Chai)',
    nameHi: 'मसाला चाय',
    category: 'Beverages',
    price: 10,
    veg: true,
    type: 'B',
    preBooking: 'no',
    batchSize: 20,
    batchTime: 8,
    buffer: 2,
    cancelCutoff: 5,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/7780801/pexels-photo-7780801.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Freshly brewed Assam tea simmered with crushed ginger, green cardamom, and milk.',
    descriptionHi: 'अदरक और इलायची के साथ ताज़ी कड़क मसाला चाय।',
    calories: 90,
    imageKeyword: 'masala chai tea',
  },
  {
    id: 'item-coffee',
    name: 'Coffee',
    nameHi: 'हॉट कॉफी',
    category: 'Beverages',
    price: 20,
    veg: true,
    type: 'B',
    preBooking: 'no',
    batchSize: 20,
    batchTime: 6,
    buffer: 2,
    cancelCutoff: 5,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/24513973/pexels-photo-24513973/free-photo-of-coffee-cup-in-hand-close-to-bouquet-of-pink-roses.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Steaming whipped hot coffee brewed with roasted beans and creamy frothy milk.',
    descriptionHi: 'झागदार दूध के साथ गरमागरम फिटी हुई क्लासिक कॉफी।',
    calories: 110,
    imageKeyword: 'hot coffee',
  },
  {
    id: 'item-cold-coffee',
    name: 'Cold Coffee',
    nameHi: 'कोल्ड कॉफी',
    category: 'Beverages',
    price: 40,
    veg: true,
    type: 'B',
    preBooking: 'no',
    batchSize: 6,
    batchTime: 4,
    buffer: 2,
    cancelCutoff: 5,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/37486084/pexels-photo-37486084/free-photo-of-top-view-of-iced-coffee-with-milk-and-ice-cubes.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Chilled blended espresso milkshake topped with velvety foam and rich cocoa dust.',
    descriptionHi: 'चॉकलेट डस्ट और झाग के साथ ठंडी ब्लेंडेड कोल्ड कॉफी।',
    calories: 210,
    imageKeyword: 'cold coffee',
  },
  {
    id: 'item-sweet-lassi',
    name: 'Sweet Lassi',
    nameHi: 'मीठी लस्सी',
    category: 'Beverages',
    price: 30,
    veg: true,
    type: 'A',
    preBooking: 'no',
    batchSize: null,
    batchTime: null,
    buffer: 0,
    cancelCutoff: 0,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/15522898/pexels-photo-15522898/free-photo-of-two-cups-of-milk-with-straws-on-a-counter.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Thick churned yogurt cooler lightly perfumed with green cardamom and saffron.',
    descriptionHi: 'इलायची और केसर की खुशबू वाली ताज़ी ठंडी मीठी लस्सी।',
    calories: 190,
    imageKeyword: 'sweet lassi',
  },
  {
    id: 'item-fresh-juice',
    name: 'Fresh Juice',
    nameHi: 'ताज़ा जूस',
    category: 'Beverages',
    price: 35,
    veg: true,
    type: 'B',
    preBooking: 'no',
    batchSize: 4,
    batchTime: 4,
    buffer: 2,
    cancelCutoff: 5,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/96974/pexels-photo-96974.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Cold-pressed seasonal orange citrus juice served chilled with zero added sugar.',
    descriptionHi: 'बिना अतिरिक्त चीनी के ताज़ा मौसमी संतरे का जूस।',
    calories: 120,
    imageKeyword: 'fresh orange juice',
  },
  {
    id: 'item-biscuits-packaged-snacks',
    name: 'Biscuits / Packaged Snacks',
    nameHi: 'बिस्कुट / पैक्ड स्नैक्स',
    category: 'Instant',
    price: 10,
    veg: true,
    type: 'A',
    preBooking: 'no',
    batchSize: null,
    batchTime: null,
    buffer: 0,
    cancelCutoff: 0,
    status: 'available',
    imageUrl:
      'https://images.pexels.com/photos/12947814/pexels-photo-12947814.jpeg?auto=compress&cs=tinysrgb&w=800&h=600&fit=crop',
    description:
      'Sealed biscuit packs and roasted nut munchies ready for instant counter pickup.',
    descriptionHi: 'तुरंत काउंटर पिकअप के लिए सीलबंद बिस्कुट और हल्के स्नैक्स पैक।',
    calories: 150,
    imageKeyword: 'biscuits snacks',
  },
];

export type MenuSeedRecord = Omit<
  MenuItemDoc,
  'createdAt' | 'updatedAt' | 'updatedBy'
>;

export function toMenuSeedRecord(item: LocalMenuItem): MenuSeedRecord {
  const isInstant = item.type === 'A';
  const isAdvance = item.type === 'D';
  const safeBatchSize = item.batchSize && item.batchSize > 0 ? item.batchSize : 1;
  const safeBatchTime = item.batchTime && item.batchTime > 0 ? item.batchTime : 0;
  const capacityMode: CapacityMode = isInstant
    ? 'stock'
    : isAdvance
      ? 'dailyLimit'
      : 'slot';
  const cancelCutoffMode: CancelCutoffMode = isInstant ? 'instant' : 'minutes';
  const availabilityStatus: AvailabilityStatus =
    item.status === 'available' ? 'AVAILABLE' : 'UNAVAILABLE';
  const slotCapacity = isInstant
    ? 100
    : isAdvance
      ? safeBatchSize * 2
      : Math.max(6, safeBatchSize * 2);

  return {
    id: item.id,
    name: item.name,
    nameHi: item.nameHi,
    description: item.description,
    descriptionHi: item.descriptionHi,
    category: item.category,
    price: item.price,
    prepType: item.type,
    preBookingType: item.preBooking,
    preBookingRequired: item.preBooking === 'required',
    batchSize: safeBatchSize,
    batchTimeMinutes: safeBatchTime,
    bufferMinutes: item.buffer,
    slotCapacity,
    capacityMode,
    ...(isAdvance ? { dailyLimit: slotCapacity } : {}),
    cancelCutoffMinutes: item.cancelCutoff,
    cancelCutoffMode,
    availabilityStatus,
    isVeg: item.veg,
    featured: Boolean(item.featured),
    imageKeyword: item.imageKeyword,
    imageUrl: item.imageUrl,
    calories: item.calories,
  };
}

export function getFallbackMenuItems(): MenuItemDoc[] {
  const fallbackTimestamp = {
    seconds: 0,
    nanoseconds: 0,
    toDate: () => new Date(0),
    toMillis: () => 0,
  } as unknown as MenuItemDoc['createdAt'];

  return MENU_ITEMS.map((item) => ({
    ...toMenuSeedRecord(item),
    createdAt: fallbackTimestamp,
    updatedAt: fallbackTimestamp,
    updatedBy: 'local-fallback',
  }));
}
