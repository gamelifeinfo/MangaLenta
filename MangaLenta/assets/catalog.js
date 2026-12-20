'use strict';
const starterTitles=[
  {
    "title": "Поднятие уровня в одиночку",
    "names": [
      "Solo Leveling"
    ],
    "description": "Даже простое подземелье для охотника Сон Джину может стать последним. После провального рейда перед ним появляется окно с заданием на завтра. Теперь он единственный, кто способен становиться сильнее после каждого боя.",
    "guideId": "https://manga-shi.org/manga/solo-leveling/",
    "catalogScore": 9.9
  },
  {
    "title": "Всеведущий читатель",
    "names": [
      "Omniscient Reader"
    ],
    "description": "Ким Докча дочитывает последний выпуск любимого веб-романа в метро. Через минуту свет в вагоне гаснет и начинается первая сцена из книги. Докча знает сюжет до самого финала, но теперь в истории появился лишний персонаж — он сам.",
    "guideId": "https://manga-shi.org/manga/orv/",
    "catalogScore": 9.7
  },
  {
    "title": "Величайший застройщик",
    "names": [
      "The Greatest Estate Developer",
      "Система всемогущего дизайнера"
    ],
    "description": "Студент-инженер просыпается в теле дворянина, чья семья тонет в долгах. У него нет армии и почти нет денег, зато он знает, как провести водопровод. Спасение поместья начинается с первой стройки и очень непростых переговоров.",
    "guideId": "https://manga-shi.org/manga/the-greatest-estate-developer/",
    "catalogScore": 9.7
  },
  {
    "title": "Наномашины",
    "names": [
      "Nano Machine",
      "Наномашина"
    ],
    "description": "Чхон Ёун растёт в клане, где наследники борются за власть. Во время нападения незнакомец вводит ему в кровь наномашину. Теперь разобраться в боевых искусствах ему помогает голос из далёкого будущего.",
    "guideId": "36410--nanomasin",
    "catalogScore": 9.19
  },
  {
    "title": "Башня Бога",
    "names": [
      "Tower of God"
    ],
    "description": "Когда Рахиль уходит в Башню, Баам решается последовать за ней. На каждом этаже его ждёт новое испытание со своими правилами. Иногда труднее всего понять, кому из остальных участников можно доверить свою спину.",
    "guideId": "https://manga-shi.org/manga/tower-of-god/",
    "catalogScore": 8.9
  },
  {
    "title": "Семья шпиона",
    "names": [
      "Spy x Family"
    ],
    "description": "Для новой миссии шпиону срочно нужны жена и ребёнок. Его выбор падает на наёмную убийцу и девочку, которая читает мысли. О секретах всей семьи знает только маленькая Аня, а впереди у неё вступительное собеседование в школу.",
    "guideId": "https://manga-shi.org/manga/spy-x-family/",
    "catalogScore": 9.4
  },
  {
    "title": "Элисед",
    "names": [
      "Eleceed"
    ],
    "description": "Джиу скрывает свою сверхъестественную скорость, пока однажды не подбирает раненого кота. Внутри пушистого толстяка прячется грозный боец Кайден. Так у Джиу появляется первый наставник, которому ещё и нужен лоток.",
    "guideId": "https://manga-shi.org/manga/elised/",
    "catalogScore": 9.6,
    "year": 2018,
    "format": "манхва"
  },
  {
    "title": "Я стал графским ублюдком",
    "names": [
      "Lout of Count’s Family"
    ],
    "description": "Читатель просыпается в теле Кейла Хенитьюза, скандального наследника графа. По сюжету романа его скоро изобьёт главный герой. Желание избежать одной драки неожиданно делает Кейла центром чужих приключений.",
    "guideId": "https://manga-shi.org/manga/lout-of-counts-family/",
    "catalogScore": 9.5
  },
  {
    "title": "Охотник-самоубийца SSS-класса",
    "names": [
      "SSS-Class Revival Hunter",
      "Охотник SSS-уровня"
    ],
    "description": "Ким Гонджа завидует лучшим охотникам Башни, пока сам не получает редкий навык. Чтобы тот сработал, герой должен погибнуть. Вскоре Гонджа находит этой странной способности совершенно неожиданное применение.",
    "guideId": "https://manga-shi.org/manga/sss-class-revival-hunter/",
    "catalogScore": 9.6
  },
  {
    "title": "Стальной алхимик",
    "names": [
      "Fullmetal Alchemist"
    ],
    "description": "Попытка вернуть мать обходится братьям Элрикам слишком дорого. Эдвард теряет руку и ногу, а Альфонс остаётся душой в пустых доспехах. В поисках способа вернуть свои тела они выходят на след философского камня.",
    "guideId": "105--fullmetal_alchemist",
    "catalogScore": 9.8,
    "year": 2001,
    "format": "манга"
  },
  {
    "title": "Младший сын мастера меча",
    "names": [
      "The Swordmaster's Son"
    ],
    "description": "Джин рождается в знаменитой семье мечников и оказывается худшим из наследников. Когда ему выпадает шанс заново прожить детство, он уже знает цену семейной славы. На этот раз Джин намерен сам выбрать, каким мечником станет.",
    "guideId": "https://manga-shi.org/manga/the-youngest-son-of-a-swordsman/",
    "catalogScore": 8.9
  },
  {
    "title": "Наёмник-подросток",
    "names": [
      "Teenage Mercenary",
      "Прирождённый наёмник"
    ],
    "description": "Выживший в авиакатастрофе мальчик вырос вдали от дома и стал наёмником. Спустя годы он возвращается к родным и надевает школьную форму. Теперь его самое важное задание — защитить семью и научиться жить рядом с ней.",
    "guideId": "https://manga-shi.org/manga/teenage-mercenary/",
    "catalogScore": 9.5
  },
  {
    "title": "Безграничный маг",
    "names": [
      "The Infinite Mage",
      "Бесконечный маг"
    ],
    "description": "Широн вырос в семье дровосека и обожает книги. Случайная встреча с магией открывает ему путь в школу волшебников. Но для мальчика без знатного имени даже право учиться придётся отстаивать.",
    "guideId": "https://manga-shi.org/manga/the-infinite-mage/",
    "catalogScore": 9
  },
  {
    "title": "Хоримия",
    "names": [
      "Horimiya"
    ],
    "description": "Одноклассники привыкли видеть Хори всеобщей любимицей, а Миямуру — молчаливым парнем с последней парты. Однажды он приводит к ней домой её младшего брата. За пределами школы этим двоим гораздо легче быть собой.",
    "guideId": "701--horimiya",
    "catalogScore": 9.5,
    "year": 2011,
    "format": "манга"
  },
  {
    "title": "Сволочь",
    "names": [
      "Bastard",
      "Ублюдок"
    ],
    "description": "Джин живёт с отцом, которого окружающие считают образцовым человеком. Только сын знает, что скрывается за закрытыми дверями их дома. Когда отец выбирает новую жертву, Джину впервые приходится открыто ему противостоять.",
    "guideId": "2035--bastard-hwang-youngchan-",
    "catalogScore": 9.1
  },
  {
    "title": "Дворянство",
    "names": [
      "Noblesse",
      "Благородство"
    ],
    "description": "Рай пробуждается после многовекового сна и оказывается в современной Корее. Старый знакомый устраивает его в школу. Пока Рай осваивает жизнь среди людей, за ним уже охотятся гости из прошлого.",
    "guideId": "203--noblesse_",
    "catalogScore": 8.95
  },
  {
    "title": "Выбери меня!",
    "names": [
      "Pick Me Up!",
      "Подними меня!"
    ],
    "description": "Знаток мобильной стратегии оказывается внутри игры в теле героя с одной звездой. Его судьбой распоряжается неопытный игрок. Чтобы отряд выдержал следующее задание, бывшему стратегу придётся лично взяться за подготовку новичков.",
    "guideId": "https://manga-shi.org/manga/pick-me-up/",
    "catalogScore": 9.6
  },
  {
    "title": "Клинок, рассекающий демонов",
    "names": [
      "Demon Slayer: Kimetsu no Yaiba"
    ],
    "description": "Вернувшись домой, Тандзиро находит в живых только сестру Нэдзуко, которая превратилась в демона. Он отправляется с ней в путь и учится владеть мечом. За каждым боем для него стоит один вопрос — можно ли вернуть сестре человеческую жизнь?",
    "guideId": "https://manga-shi.org/manga/kimetsu-no-yaiba/",
    "catalogScore": 9.4
  },
  {
    "title": "Звёздный мастер меча",
    "names": [
      "The Stellar Swordmaster",
      "Звёздный мечник"
    ],
    "description": "Влад вырос в трущобах и привык смотреть на рыцарей издали. После удара молнии он начинает слышать таинственный голос. Путь к собственному мечу начинается для него с потери единственного дома.",
    "guideId": "https://manga-shi.org/manga/the-stellar-swordmaster/",
    "catalogScore": 9.5
  },
  {
    "title": "Нуб максимального уровня",
    "names": [
      "I’m the Max-Level Newbie",
      "Поднятие уровня в одиночку: Новичок"
    ],
    "description": "Джинхёк годами проходил игру о неприступной башне. Когда та появляется посреди города, вчерашние игровые секреты становятся вопросом выживания. Теперь у него всего одна попытка.",
    "guideId": "https://manga-shi.org/manga/im-the-max-level-newbie/",
    "catalogScore": 9.1
  }
];
const guideAliasIndex=new Map();
starterTitles.forEach((title,index)=>{
  for(const alias of titles(title)){const key=normalizeTitle(alias);if(!guideAliasIndex.has(key))guideAliasIndex.set(key,index);}
});
function guideLookup(keys){
  let index=Infinity;
  for(const key of keys){const hit=guideAliasIndex.get(key);if(hit!==undefined&&hit<index)index=hit;}
  return Number.isFinite(index)?index:-1;
}

// Stable aliases from the curated catalogue, without fuzzy title matching.
for(const story of starterTitles){
  const existing=knownTitle(story.title);
  if(existing)existing.names=strings([existing.names,story.names]);
  else knownSeries.push(story);
}
const themes=[
  'подземелья уровни фэнтези бои','выживание уровни фэнтези регрессия','комедия фэнтези перерождение',
  'единоборства бои технологии','испытания фэнтези бои','семья комедия шпионы',
  'школа комедия сверхсилы бои','фэнтези перерождение семья','уровни регрессия испытания',
  'семья приключения фэнтези магия','регрессия мечи семья фэнтези','школа бои семья',
  'магия школа фэнтези','школа романтика комедия','психология триллер семья',
  'сверхсилы школа бои','уровни испытания выживание','мечи семья бои приключения',
  'мечи приключения фэнтези','уровни испытания подземелья'
].map(line=>line.split(' '));
const canonicalNames=new Map();
for(const story of knownSeries)for(const name of titles(story)){
  const key=normalizeTitle(name);
  if(!canonicalNames.has(key))canonicalNames.set(key,normalizeTitle(story.title));
}
function canonicalName(title){
  const key=normalizeTitle(title);
  return canonicalNames.get(key)||key;
}
function personalPicks(history,saved){
  const weights=new Map(),skip=new Set();
  const indexFor=t=>guideLookup([canonicalName(t.title),...titles(t).map(normalizeTitle)]);
  function vote(t,weight){
    const index=indexFor(t);
    if(index<0)return;
    skip.add(index);
    for(const theme of themes[index]||[])weights.set(theme,(weights.get(theme)||0)+weight);
  }
  for(const entry of history.slice().sort((a,b)=>b.time-a.time).slice(0,40)){
    vote(entry.snap,1+Math.min(4,Math.log2(1+entry.chapters.length)));
  }
  for(const t of saved)vote(t,t.shelf==='Дроп'?-5:t.shelf==='Прочитано'?3:1);
  const picks=starterTitles.map((story,index)=>{
    const tags=themes[index]||[];
    const score=tags.reduce((n,tag)=>n+(weights.get(tag)||0),0)/Math.sqrt(tags.length||1);
    const reason=tags.filter(tag=>weights.get(tag)>0).sort((a,b)=>weights.get(b)-weights.get(a))[0];
    return {story,index,score,reason};
  }).filter(x=>!skip.has(x.index)).sort((a,b)=>b.score-a.score);
  return picks.slice(0,8);
}
