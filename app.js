'use strict';
/* 影视舱 MediaShell - renderer */
const $ = (s) => document.querySelector(s);
// v1.22：支持第二个「作用域容器」参数。此前定义只收一个参数，但项目里 20+ 处
// 调用写成 $$('.ep', epGrid) / $$('.row-item', c) 想限定在某个容器内，第二个参数被静默忽略，
// 实际退化成全 document 查询 → 会误把播放器里残留的同名节点一起绑定（点集数/删历史串行）。
const $$ = (s, root) => Array.from((root || document).querySelectorAll(s));
const MS = window.MediaShell;

const state = {
  config: null,
  sites: [],
  site: null,        // current selected site
  view: 'home',
  bootReady: false,   // 启动测速完成标记
  typeMap: {},       // siteKey -> {name:id}
  catList: {},       // siteKey -> [{id,name,pid}] 站点真实分类(来自 ac=list 的 class 字段)
  catCache: {},      // v1.20：分类结果内存缓存（5 分钟 TTL），避免反复打站触发限流
  favorites: loadLS('ms_favorites', []),
  history: loadLS('ms_history', []),
  follow: loadLS('ms_follow', []),   // v1.23：追剧列表（有更新提醒）
  playerHls: null,
  // v1.13：点播播放器改为 ArtPlayer（参考 TVBox Desktop），artHls 是被 customType 创建的 hls 实例
  art: null,
  artHls: null,
  currentPlay: null, // {title, episodes, srcIdx}
  // v1.14：续播待办——历史页点击时写入，详情加载完成后消费并清空
  // { pos(秒), ep(集名), src(线路名) }；只在「从历史进入」时有值
  pendingResume: null,
  settings: {},      // 用户设置（主题/弹幕等），由主进程持久化
  shellMode: true,   // 空壳模式：还没导入任何影视接口
};

function loadLS(k, def) { try { return JSON.parse(localStorage.getItem(k)) || def; } catch (e) { return def; } }
function saveLS(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(t._t); t._t = setTimeout(() => t.classList.add('hidden'), 2200);
}
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function isCMS(site) { return /^https?:\/\//i.test(String(site.api || '')); }
// v1.23: GB2312 一级汉字(3755字)拼音首字母分组表，按区位分界生成，未收录字记 ? 通配
const PY_GROUPS = {
  "A": "啊阿埃挨哎唉哀皑癌蔼矮艾碍爱隘鞍氨安俺按暗岸胺案肮昂盎凹敖熬翱袄傲奥懊澳",
  "B": "芭捌扒叭吧笆八疤巴拔跋靶把耙坝霸罢爸白柏百摆佰败拜稗斑班搬扳般颁板版扮拌伴瓣半办绊邦帮梆榜膀绑棒磅蚌镑傍谤苞胞包褒剥薄雹保堡饱宝抱报暴豹鲍爆杯碑悲卑北辈背贝钡倍狈备惫焙被奔苯本笨崩绷甭泵蹦迸逼鼻比鄙笔彼碧蓖蔽毕毙毖币庇痹闭敝弊必辟壁臂避陛鞭边编贬扁便变卞辨辩辫遍标彪膘表鳖憋别瘪彬斌濒滨宾摈兵冰柄丙秉饼炳病并玻菠播拨钵波博勃搏铂箔伯帛舶脖膊渤泊驳捕卜哺补埠不布步簿部怖",
  "C": "擦猜裁材才财睬踩采彩菜蔡餐参蚕残惭惨灿苍舱仓沧藏操糙槽曹草厕策侧册测层蹭插叉茬茶查碴搽察岔差诧拆柴豺搀掺蝉馋谗缠铲产阐颤昌猖场尝常长偿肠厂敞畅唱倡超抄钞朝嘲潮巢吵炒车扯撤掣彻澈郴臣辰尘晨忱沉陈趁衬撑称城橙成呈乘程惩澄诚承逞骋秤吃痴持匙池迟弛驰耻齿侈尺赤翅斥炽充冲虫崇宠抽酬畴踌稠愁筹仇绸瞅丑臭初出橱厨躇锄雏滁除楚础储矗搐触处揣川穿椽传船喘串疮窗幢床闯创吹炊捶锤垂春椿醇唇淳纯蠢戳绰疵茨磁雌辞慈瓷词此刺赐次聪葱囱匆从丛凑粗醋簇促蹿篡窜摧崔催脆瘁粹淬翠村存寸磋撮搓措挫错",
  "D": "搭达答瘩打大呆歹傣戴带殆代贷袋待逮怠耽担丹单郸掸胆旦氮但惮淡诞弹蛋当挡党荡档刀捣蹈倒岛祷导到稻悼道盗德得的蹬灯登等瞪凳邓堤低滴迪敌笛狄涤翟嫡抵底地蒂第帝弟递缔颠掂滇碘点典靛垫电佃甸店惦奠淀殿碉叼雕凋刁掉吊钓调跌爹碟蝶迭谍叠丁盯叮钉顶鼎锭定订丢东冬董懂动栋侗恫冻洞兜抖斗陡豆逗痘都督毒犊独读堵睹赌杜镀肚度渡妒端短锻段断缎堆兑队对墩吨蹲敦顿囤钝盾遁掇哆多夺垛躲朵跺舵剁惰堕",
  "E": "蛾峨鹅俄额讹娥恶厄扼遏鄂饿恩而儿耳尔饵洱二贰",
  "F": "发罚筏伐乏阀法珐藩帆番翻樊矾钒繁凡烦反返范贩犯饭泛坊芳方肪房防妨仿访纺放菲非啡飞肥匪诽吠肺废沸费芬酚吩氛分纷坟焚汾粉奋份忿愤粪丰封枫蜂峰锋风疯烽逢冯缝讽奉凤佛否夫敷肤孵扶拂辐幅氟符伏俘服浮涪福袱弗甫抚辅俯釜斧脯腑府腐赴副覆赋复傅付阜父腹负富讣附妇缚咐",
  "G": "噶嘎该改概钙盖溉干甘杆柑竿肝赶感秆敢赣冈刚钢缸肛纲岗港杠篙皋高膏羔糕搞镐稿告哥歌搁戈鸽胳疙割革葛格蛤阁隔铬个各给根跟耕更庚羹埂耿梗工攻功恭龚供躬公宫弓巩汞拱贡共钩勾沟苟狗垢构购够辜菇咕箍估沽孤姑鼓古蛊骨谷股故顾固雇刮瓜剐寡挂褂乖拐怪棺关官冠观管馆罐惯灌贯光广逛瑰规圭硅归龟闺轨鬼诡癸桂柜跪贵刽辊滚棍锅郭国果裹过",
  "H": "哈骸孩海氦亥害骇酣憨邯韩含涵寒函喊罕翰撼捍旱憾悍焊汗汉夯杭航壕嚎豪毫郝好耗号浩呵喝荷菏核禾和何合盒貉阂河涸赫褐鹤贺嘿黑痕很狠恨哼亨横衡恒轰哄烘虹鸿洪宏弘红喉侯猴吼厚候后呼乎忽瑚壶葫胡蝴狐糊湖弧虎唬护互沪户花哗华猾滑画划化话槐徊怀淮坏欢环桓还缓换患唤痪豢焕涣宦幻荒慌黄磺蝗簧皇凰惶煌晃幌恍谎灰挥辉徽恢蛔回毁悔慧卉惠晦贿秽会烩汇讳诲绘荤昏婚魂浑混豁活伙火获或惑霍货祸",
  "J": "击圾基机畸稽积箕肌饥迹激讥鸡姬绩缉吉极棘辑籍集及急疾汲即嫉级挤几脊己蓟技冀季伎祭剂悸济寄寂计记既忌际妓继纪嘉枷夹佳家加荚颊贾甲钾假稼价架驾嫁歼监坚尖笺间煎兼肩艰奸缄茧检柬碱硷拣捡简俭剪减荐槛鉴践贱见键箭件健舰剑饯渐溅涧建僵姜将浆江疆蒋桨奖讲匠酱降蕉椒礁焦胶交郊浇骄娇嚼搅铰矫侥脚狡角饺缴绞剿教酵轿较叫窖揭接皆秸街阶截劫节桔杰捷睫竭洁结解姐戒藉芥界借介疥诫届巾筋斤金今津襟紧锦仅谨进靳晋禁近烬浸尽劲荆兢茎睛晶鲸京惊精粳经井警景颈静境敬镜径痉靖竟竞净炯窘揪究纠玖韭久灸九酒厩救旧臼舅咎就疚鞠拘狙疽居驹菊局咀矩举沮聚拒据巨具距踞锯俱句惧炬剧捐鹃娟倦眷卷绢撅攫抉掘倔爵觉决诀绝均菌钧军君峻俊竣浚郡骏",
  "K": "喀咖卡咯开揩楷凯慨刊堪勘坎砍看康慷糠扛抗亢炕考拷烤靠坷苛柯棵磕颗科壳咳可渴克刻客课肯啃垦恳坑吭空恐孔控抠口扣寇枯哭窟苦酷库裤夸垮挎跨胯块筷侩快宽款匡筐狂框矿眶旷况亏盔岿窥葵奎魁傀馈愧溃坤昆捆困括扩廓阔",
  "L": "垃拉喇蜡腊辣啦莱来赖蓝婪栏拦篮阑兰澜谰揽览懒缆烂滥琅榔狼廊郎朗浪捞劳牢老佬姥酪烙涝勒乐雷镭蕾磊累儡垒擂肋类泪棱楞冷厘梨犁黎篱狸离漓理李里鲤礼莉荔吏栗丽厉励砾历利傈例俐痢立粒沥隶力璃哩俩联莲连镰廉怜涟帘敛脸链恋炼练粮凉梁粱良两辆量晾亮谅撩聊僚疗燎寥辽潦了撂镣廖料列裂烈劣猎琳林磷霖临邻鳞淋凛赁吝拎玲菱零龄铃伶羚凌灵陵岭领另令溜琉榴硫馏留刘瘤流柳六龙聋咙笼窿隆垄拢陇楼娄搂篓漏陋芦卢颅庐炉掳卤虏鲁麓碌露路赂鹿潞禄录陆戮驴吕铝侣旅履屡缕虑氯律率滤绿峦挛孪滦卵乱掠略抡轮伦仑沦纶论萝螺罗逻锣箩骡裸落洛骆络",
  "M": "妈麻玛码蚂马骂嘛吗埋买麦卖迈脉瞒馒蛮满蔓曼慢漫谩芒茫盲氓忙莽猫茅锚毛矛铆卯茂冒帽貌贸么玫枚梅酶霉煤没眉媒镁每美昧寐妹媚门闷们萌蒙檬盟锰猛梦孟眯醚靡糜迷谜弥米秘觅泌蜜密幂棉眠绵冕免勉娩缅面苗描瞄藐秒渺庙妙蔑灭民抿皿敏悯闽明螟鸣铭名命谬摸摹蘑模膜磨摩魔抹末莫墨默沫漠寞陌谋牟某拇牡亩姆母墓暮幕募慕木目睦牧穆",
  "N": "拿哪呐钠那娜纳氖乃奶耐奈南男难囊挠脑恼闹淖呢馁内嫩能妮霓倪泥尼拟你匿腻逆溺蔫拈年碾撵捻念娘酿鸟尿捏聂孽啮镊镍涅您柠狞凝宁拧泞牛扭钮纽脓浓农弄奴努怒女暖虐疟挪懦糯诺",
  "O": "哦欧鸥殴藕呕偶沤",
  "P": "啪趴爬帕怕琶拍排牌徘湃派攀潘盘磐盼畔判叛乓庞旁耪胖抛咆刨炮袍跑泡呸胚培裴赔陪配佩沛喷盆砰抨烹澎彭蓬棚硼篷膨朋鹏捧碰坯砒霹批披劈琵毗啤脾疲皮匹痞僻屁譬篇偏片骗飘漂瓢票撇瞥拼频贫品聘乒坪苹萍平凭瓶评屏坡泼颇婆破魄迫粕剖扑铺仆莆葡菩蒲埔朴圃普浦谱曝瀑",
  "Q": "期欺栖戚妻七凄漆柒沏其棋奇歧畦崎脐齐旗祈祁骑起岂乞企启契砌器气迄弃汽泣讫掐恰洽牵扦钎铅千迁签仟谦乾黔钱钳前潜遣浅谴堑嵌欠歉枪呛腔羌墙蔷强抢橇锹敲悄桥瞧乔侨巧鞘撬翘峭俏窍切茄且怯窃钦侵亲秦琴勤芹擒禽寝沁青轻氢倾卿清擎晴氰情顷请庆琼穷秋丘邱球求囚酋泅趋区蛆曲躯屈驱渠取娶龋趣去圈颧权醛泉全痊拳犬券劝缺炔瘸却鹊榷确雀裙群",
  "R": "然燃冉染瓤壤攘嚷让饶扰绕惹热壬仁人忍韧任认刃妊纫扔仍日戎茸蓉荣融熔溶容绒冗揉柔肉茹蠕儒孺如辱乳汝入褥软阮蕊瑞锐闰润若弱",
  "S": "撒洒萨腮鳃塞赛三叁伞散桑嗓丧搔骚扫嫂瑟色涩森僧莎砂杀刹沙纱傻啥煞筛晒珊苫杉山删煽衫闪陕擅赡膳善汕扇缮墒伤商赏晌上尚裳梢捎稍烧芍勺韶少哨邵绍奢赊蛇舌舍赦摄射慑涉社设砷申呻伸身深娠绅神沈审婶甚肾慎渗声生甥牲升绳省盛剩胜圣师失狮施湿诗尸虱十石拾时什食蚀实识史矢使屎驶始式示士世柿事拭誓逝势是嗜噬适仕侍释饰氏市恃室视试收手首守寿授售受瘦兽蔬枢梳殊抒输叔舒淑疏书赎孰熟薯暑曙署蜀黍鼠属术述树束戍竖墅庶数漱恕刷耍摔衰甩帅栓拴霜双爽谁水睡税吮瞬顺舜说硕朔烁斯撕嘶思私司丝死肆寺嗣四伺似饲巳松耸怂颂送宋讼诵搜艘擞嗽苏酥俗素速粟僳塑溯宿诉肃酸蒜算虽隋随绥髓碎岁穗遂隧祟孙损笋蓑梭唆缩琐索锁所",
  "T": "塌他它她塔獭挞蹋踏胎苔抬台泰酞太态汰坍摊贪瘫滩坛檀痰潭谭谈坦毯袒碳探叹炭汤塘搪堂棠膛唐糖倘躺淌趟烫掏涛滔绦萄桃逃淘陶讨套特藤腾疼誊梯剔踢锑提题蹄啼体替嚏惕涕剃屉天添填田甜恬舔腆挑条迢眺跳贴铁帖厅听烃汀廷停亭庭挺艇通桐酮瞳同铜彤童桶捅筒统痛偷投头透凸秃突图徒途涂屠土吐兔湍团推颓腿蜕褪退吞屯臀拖托脱鸵陀驮驼椭妥拓唾",
  "W": "挖哇蛙洼娃瓦袜歪外豌弯湾玩顽丸烷完碗挽晚皖惋宛婉万腕汪王亡枉网往旺望忘妄威巍微危韦违桅围唯惟为潍维苇萎委伟伪尾纬未蔚味畏胃喂魏位渭谓尉慰卫瘟温蚊文闻纹吻稳紊问嗡翁瓮挝蜗涡窝我斡卧握沃巫呜钨乌污诬屋无芜梧吾吴毋武五捂午舞伍侮坞戊雾晤物勿务悟误",
  "X": "昔熙析西硒矽晰嘻吸锡牺稀息希悉膝夕惜熄烯溪汐犀檄袭席习媳喜铣洗系隙戏细瞎虾匣霞辖暇峡侠狭下厦夏吓掀锨先仙鲜纤咸贤衔舷闲涎弦嫌显险现献县腺馅羡宪陷限线相厢镶香箱襄湘乡翔祥详想响享项巷橡像向象萧硝霄削哮嚣销消宵淆晓小孝校肖啸笑效楔些歇蝎鞋协挟携邪斜胁谐写械卸蟹懈泄泻谢屑薪芯锌欣辛新忻心信衅星腥猩惺兴刑型形邢行醒幸杏性姓兄凶胸匈汹雄熊休修羞朽嗅锈秀袖绣墟戌需虚嘘须徐许蓄酗叙旭序畜恤絮婿绪续轩喧宣悬旋玄选癣眩绚靴薛学穴雪血勋熏循旬询寻驯巡殉汛训讯逊迅",
  "Y": "压押鸦鸭呀丫芽牙蚜崖衙涯雅哑亚讶焉咽阉烟淹盐严研蜒岩延言颜阎炎沿奄掩眼衍演艳堰燕厌砚雁唁彦焰宴谚验殃央鸯秧杨扬佯疡羊洋阳氧仰痒养样漾邀腰妖瑶摇尧遥窑谣姚咬舀药要耀椰噎耶爷野冶也页掖业叶曳腋夜液一壹医揖铱依伊衣颐夷遗移仪胰疑沂宜姨彝椅蚁倚已乙矣以艺抑易邑屹亿役臆逸肄疫亦裔意毅忆义益溢诣议谊译异翼翌绎茵荫因殷音阴姻吟银淫寅饮尹引隐印英樱婴鹰应缨莹萤营荧蝇迎赢盈影颖硬映哟拥佣臃痈庸雍踊蛹咏泳涌永恿勇用幽优悠忧尤由邮铀犹油游酉有友右佑釉诱又幼迂淤于盂榆虞愚舆余俞逾鱼愉渝渔隅予娱雨与屿禹宇语羽玉域芋郁吁遇喻峪御愈欲狱育誉浴寓裕预豫驭鸳渊冤元垣袁原援辕园员圆猿源缘远苑愿怨院曰约越跃钥岳粤月悦阅耘云郧匀陨允运蕴酝晕韵孕",
  "Z": "匝砸杂栽哉灾宰载再在咱攒暂赞赃脏葬遭糟凿藻枣早澡蚤躁噪造皂灶燥责择则泽贼怎增憎曾赠扎喳渣札轧铡闸眨栅榨咋乍炸诈摘斋宅窄债寨瞻毡詹粘沾盏斩辗崭展蘸栈占战站湛绽樟章彰漳张掌涨杖丈帐账仗胀瘴障招昭找沼赵照罩兆肇召遮折哲蛰辙者锗蔗这浙珍斟真甄砧臻贞针侦枕疹诊震振镇阵蒸挣睁征狰争怔整拯正政帧症郑证芝枝支吱蜘知肢脂汁之织职直植殖执值侄址指止趾只旨纸志挚掷至致置帜峙制智秩稚质炙痔滞治窒中盅忠钟衷终种肿重仲众舟周州洲诌粥轴肘帚咒皱宙昼骤珠株蛛朱猪诸诛逐竹烛煮拄瞩嘱主著柱助蛀贮铸筑住注祝驻抓爪拽专砖转撰赚篆桩庄装妆撞壮状椎锥追赘坠缀谆准捉拙卓桌琢茁酌啄着灼浊兹咨资姿滋淄孜紫仔籽滓子自渍字鬃棕踪宗综总纵邹走奏揍租足卒族祖诅阻组钻纂嘴醉最罪尊遵昨左佐柞做作坐座",
};

// v1.23：拼音首字母索引（GB2312 一级字库查表，零外部依赖；未收录字记 ? 通配）
const PY_MAP = Object.create(null);
Object.keys(PY_GROUPS).forEach((L) => {
  for (const ch of PY_GROUPS[L]) PY_MAP[ch] = L;
});
const PY_IDX = { KEY: 'ms_py_index', MAX: 5000, map: loadLS('ms_py_index', {}) };
let PY_SAVE_T = 0;
function pyInitials(name) {
  let out = '';
  for (const ch of String(name || '')) {
    const L = PY_MAP[ch];
    out += L || (/[A-Za-z0-9]/.test(ch) ? ch.toUpperCase() : '?');
  }
  return out;
}
function pyRemember(name) {
  const n = String(name || '').trim();
  if (!n || PY_IDX.map[n]) return;
  PY_IDX.map[n] = pyInitials(n);
  const keys = Object.keys(PY_IDX.map);
  if (keys.length > PY_IDX.MAX) {
    keys.slice(0, keys.length - Math.floor(PY_IDX.MAX / 2)).forEach((k) => delete PY_IDX.map[k]);
  }
  if (!PY_SAVE_T) {
    PY_SAVE_T = setTimeout(() => { PY_SAVE_T = 0; saveLS(PY_IDX.KEY, PY_IDX.map); }, 900);
  }
}
function pyHas(name, kw) {
  const py = pyInitials(name);
  const k = String(kw || '').toUpperCase();
  if (!k || !py) return false;
  if (py.indexOf(k) >= 0) return true;
  if (py.indexOf('?') >= 0) {
    try { return new RegExp(py.replace(/\?/g, '[A-Z]')).test(k); } catch (e) { return false; }
  }
  return false;
}
function pyCandidates(kw, limit) {
  const k = String(kw || '').toUpperCase().trim();
  const n = limit || 7;
  if (!/^[A-Z]{2,12}$/.test(k)) return [];
  const out = [];
  Object.keys(PY_IDX.map).forEach((name) => {
    const py = PY_IDX.map[name];
    if (!py || !pyHas(name, k)) return;
    const pos = py.indexOf(k);
    out.push({ name, score: (pos < 0 ? 100 : pos) * 10 + Math.abs(py.length - k.length) });
  });
  out.sort((a, b) => a.score - b.score || a.name.length - b.name.length);
  return out.slice(0, n).map((x) => x.name);
}


// ---- v1.17：失败源降级休息（借鉴影视仓 SourceBench，JS 独立实现，不复制其代码）----
// 机制：某站连续 N 轮「别人有结果、它没有」→ 休息一段时间不参与搜索；
// 有响应立即清零；全站都在休息时全部恢复（宁可慢答也不要无答）。状态落盘，重启有效。
// 关键：只在同一轮里「有别的站成功」时才记失败——全网断网时谁都不记，避免误伤。
const BENCH = {
  LANES: ['search', 'discovery'],
  FAILED_ROUNDS: 3,
  REST_MS: 30 * 60 * 1000,
  KEY: 'ms_site_bench',
};
function benchLoad() {
  const d = loadLS(BENCH.KEY, null);
  const out = {};
  BENCH.LANES.forEach((lane) => { out[lane] = (d && d[lane] && typeof d[lane] === 'object') ? d[lane] : {}; });
  return out;
}
let siteBench = benchLoad();
function benchSave() { saveLS(BENCH.KEY, siteBench); }
function benchLane(lane) { return BENCH.LANES.indexOf(lane) >= 0 ? lane : 'search'; }
// 休息剩余毫秒（0=不休息）；时钟回退或残留超长记录都视为未休息
function benchRemaining(id, lane) {
  const e = (siteBench[benchLane(lane)] || {})[id];
  if (!e || !e.until) return 0;
  const left = e.until - Date.now();
  return (left > 0 && left <= BENCH.REST_MS) ? left : 0;
}
function benchResting(id, lane) { return benchRemaining(id, lane) > 0; }
// 过滤出可用站点；若全部在休息则返回原列表（避免无站可搜）
function benchActive(items, lane, idOf) {
  const key = idOf || ((x) => x && x.key);
  const active = items.filter((x) => !benchResting(key(x), lane));
  return active.length ? active : items;
}
// 记一次失败：仅在「本轮有别的站成功」时由调用方触发；休息中忽略
function benchFailed(id, lane) {
  if (!id) return;
  const L = benchLane(lane), map = siteBench[L];
  if (benchResting(id, L)) return;
  const e = map[id] || (map[id] = { rounds: 0, until: 0 });
  e.rounds = Math.min((e.rounds || 0) + 1, BENCH.FAILED_ROUNDS);
  if (e.rounds >= BENCH.FAILED_ROUNDS) e.until = Date.now() + BENCH.REST_MS;
  benchSave();
}
function benchAnswered(id, lane) {
  if (!id) return;
  const L = benchLane(lane), map = siteBench[L];
  if (map[id]) { delete map[id]; benchSave(); }
}

// ---- v1.17：配置刷新四态判定（借鉴影视仓 VodConfigFetch，JS 独立实现）----
// 重拉订阅地址时区分四种结果，决定是否覆盖落盘配置：
//   SAME / CHANGED   —— 正常拿到配置；
//   UNREACHABLE      —— 网络/超时/5xx：保留上次成功配置（不限时长），不覆盖；
//   REFUSED          —— 明确拒绝（msg / 空 sites / 非法 JSON）：也不覆盖现有配置，
//                       但提示用户"地址返回的不是有效配置"，与网络问题区分开。
// 纯函数，便于单测；不碰 state / 不落盘。
function classifyCfgRefresh(r, prevCfg) {
  if (r && r.error) return 'UNREACHABLE';
  if (!r || !r.body) return 'UNREACHABLE';
  let next;
  try { next = JSON.parse(r.body); } catch (e) { return 'REFUSED'; }
  if (!next || typeof next !== 'object') return 'REFUSED';
  if (next.msg) return 'REFUSED';                       // 服务端明确回了消息（非配置）
  if (!Array.isArray(next.sites) || !next.sites.length) return 'REFUSED';  // 多级索引不算末级配置
  if (prevCfg && JSON.stringify(next) === JSON.stringify(prevCfg)) return 'SAME';
  return 'CHANGED';
}
// 记录一次成功配置的轻量元信息（不含 sites 正文，避免重复占用空间）
function saveCfgMeta(cfg, url) {
  try {
    saveLS('ms_cfg_meta', { url: url || '', at: Date.now(), sites: (cfg && cfg.sites || []).length });
  } catch (e) {}
}

// ---- v1.17：详情落盘缓存（借鉴影视仓 VodDetailCache，JS 独立实现）----
// 最近看过的详情存到 localStorage，从历史再打开时先用旧详情秒起播、后台再拉新的。
// 只存渲染必需的精简字段（播放列表可能很长），40 部 / 3 天 TTL，按配置+站+片 MD5 命名。
const DETAIL_DISK = { KEY: 'ms_detail_disk', TTL: 3 * 24 * 60 * 60 * 1000, MAX: 40, VERSION: 1 };
const DETAIL_FIELDS = ['vod_name', 'vod_pic', 'vod_class', 'vod_year', 'vod_actor', 'vod_content', 'vod_remarks', 'vod_play_from', 'vod_play_url', 'vod_id'];
function detailKey(site, id) { return (state.config && state.config.url || '') + '|' + site.key + '|' + id; }
function detailHash(s) {
  // 轻量 32 位哈希（FNV-1a），避免引入 crypto；localStorage 键足够
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 0x01000193) >>> 0; }
  return h.toString(36);
}
function detailDiskLoad() { const d = loadLS(DETAIL_DISK.KEY, null); return (d && d.v === DETAIL_DISK.VERSION && d.items && typeof d.items === 'object') ? d.items : {}; }
function detailDiskGet(site, id) {
  const items = detailDiskLoad();
  const rec = items[detailHash(detailKey(site, id))];
  if (!rec) return null;
  const age = Date.now() - rec.at;
  if (age < 0 || age >= DETAIL_DISK.TTL) { delete items[detailHash(detailKey(site, id))]; saveLS(DETAIL_DISK.KEY, { v: DETAIL_DISK.VERSION, items }); return null; }
  return rec.d;
}
function detailDiskPut(site, id, v) {
  // 无可播放地址不存（避免缓存半成品）
  if (!v || !v.vod_play_url) return;
  const slim = {};
  DETAIL_FIELDS.forEach((k) => { if (v[k] != null) slim[k] = v[k]; });
  try {
    const items = detailDiskLoad();
    items[detailHash(detailKey(site, id))] = { at: Date.now(), d: slim };
    // 超限：按时间淘汰最旧的（保留 MAX 部）
    const keys = Object.keys(items);
    if (keys.length > DETAIL_DISK.MAX) {
      keys.sort((a, b) => (items[a].at || 0) - (items[b].at || 0));
      keys.slice(0, keys.length - DETAIL_DISK.MAX).forEach((k) => delete items[k]);
    }
    saveLS(DETAIL_DISK.KEY, { v: DETAIL_DISK.VERSION, items });
  } catch (e) {}   // localStorage 满：静默跳过，不影响播放
}

// ---------- 设置（主题 / 弹幕）----------
function applyTheme(theme) {
  const t = theme === 'light' ? 'light' : 'dark';
  document.body.classList.toggle('light', t === 'light');
  document.body.classList.toggle('dark', t !== 'light');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'light' ? '#f4f6fa' : '#0d0f14');
}
async function saveSettings(patch) {
  try { state.settings = await MS.saveSettings(patch) || Object.assign({}, state.settings, patch); }
  catch (e) { state.settings = Object.assign({}, state.settings, patch); }
  return state.settings;
}

// ---------- config load ----------
async function loadConfig() {
  // 订阅来自用户存储（导入一次即持久化，重开自动加载）；不再读应用内置资源
  let cfg = null;
  try { cfg = await MS.getSubscription(); } catch (e) { cfg = null; }
  if (!cfg || !Array.isArray(cfg.sites) || !cfg.sites.length) {
    state.shellMode = true;
    state.config = null;
    state.sites = [];
    state.site = null;
    renderShell();
    return;
  }
  state.shellMode = false;
  state.config = cfg;
  state.sites = cfg.sites || [];
  if (!state.site) {
    // 记住上次成功使用的站；若它已失效则回退到第一个 CMS 站
    const last = state.settings.lastSite || loadLS('ms_last_site', '');
    const byKey = state.sites.find((s) => s.key === last);
    state.site = (byKey && isCMS(byKey)) ? byKey : (state.sites.find(isCMS) || state.sites[0]);
  }
  renderSites();
  $('#siteCount').textContent = '(' + state.sites.length + ')';
  if (state.view === 'home') renderHome();
}

// 空壳引导页：首次启动没有任何影视资源，引导用户导入订阅
function renderShell() {
  $('#siteCount').textContent = '(0)';
  $('#siteList').innerHTML = '<div class="empty" style="font-size:12px;padding:10px 6px;">尚未导入影视接口</div>';
  const c = $('#content');
  c.innerHTML =
    '<div class="shell-hero">' +
      '<div class="sh-logo">▶</div>' +
      '<h2>欢迎使用影视舱 MediaShell</h2>' +
      '<p>本应用不内置任何影视资源。<br>请先导入影视仓 / TVBox 的 JSON 接口配置，之后本机会自动保存，下次打开直接使用。</p>' +
      '<div class="shell-steps">' +
        '<div><span class="num">1</span>准备一个 <b>影视仓 / TVBox 配置地址</b>（JSON 格式，含 sites 字段）</div>' +
        '<div><span class="num">2</span>点击下方 <b>导入订阅</b> 粘贴该地址</div>' +
        '<div><span class="num">3</span>导入成功后 <b>分类与资源自动适配</b> 该接口提供的站点</div>' +
      '</div>' +
      '<div class="shell-actions">' +
        '<button id="btnShellImport" class="primary-btn">＋ 导入订阅</button>' +
        '<button id="btnShellBackup" class="ghost-btn">⬆ 导入配置备份</button>' +
      '</div>' +
    '</div>';
  const bi = $('#btnShellImport'); if (bi) bi.onclick = () => $('#importDialog').classList.remove('hidden');
  const bb = $('#btnShellBackup'); if (bb) bb.onclick = importBackupFile;
}

function renderSites() {
  const box = $('#siteList'); box.innerHTML = '';
  state.sites.forEach((s) => {
    const d = document.createElement('div');
    const cms = isCMS(s);
    d.className = 'site-item' + (state.site && s.key === state.site.key ? ' active' : '') + (cms ? '' : ' spider');
    d.innerHTML = esc(s.name || s.key) + '<span class="kind">' + (cms ? '点播 · CMS' : '插件源 (桌面端不可用)') + '</span>';
    d.title = cms ? s.api : '该站需安卓影视仓插件，桌面端不支持';
    d.onclick = () => {
      if (!cms) { toast('该源依赖影视仓插件(jar)，桌面壳无法运行，请用安卓影视仓'); return; }
      state.site = s; renderSites();
      if (state.view === 'home' || state.view === 'search' || state.view === 'favorite' || state.view === 'history') renderHome();
    };
    box.appendChild(d);
  });
}

// ---------- CMS helpers ----------
function apiBase(site) { return String(site.api).replace(/[?&]$/, ''); }
// v1.18：给点播 HLS 请求补 Referer。优先用站点配置里显式写的 referer；
// 没有就回退到该站 API 的 origin（采集站防盗链通常按同源校验）。
function siteReferer(site) {
  if (site && site.referer) return String(site.referer);
  try { return new URL(apiBase(site)).origin + '/'; } catch (e) { return ''; }
}
function join(base, params) {
  const q = Object.keys(params).filter((k) => params[k] !== undefined && params[k] !== null)
    .map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(params[k])).join('&');
  return base + (base.indexOf('?') >= 0 ? '&' : '?') + q;
}
async function cmsGet(url, timeout = 15000) {
  const r = await MS.httpGet(url, { 'User-Agent': 'okhttp/3.15', 'Accept': 'application/json,text/plain,*/*' }, timeout);
  if (r.error || !r.body) throw new Error(r.error || '空响应');
  try { return JSON.parse(r.body); }
  catch (e) { throw new Error('接口返回非 JSON：' + r.body.slice(0, 60)); }
}
// 苹果CMS ac=list 同时返回 list(视频)与 class(分类)。分类在 class，绝不能用 list 当分类。
// 返回 { map: {name:id}, cats: [{id,name,pid}] }
async function fetchCats(site) {
  if (state.catList[site.key]) return state.catList[site.key];
  let cats = [];
  try {
    const d = await cmsGet(join(apiBase(site), { ac: 'list' }), 6000);
    const arr = d.class || d.type || [];
    (Array.isArray(arr) ? arr : Object.values(arr)).forEach((x) => {
      if (x && x.type_name != null && x.type_id != null) {
        cats.push({ id: x.type_id, name: String(x.type_name), pid: x.type_pid != null ? x.type_pid : 0 });
      }
    });
  } catch (e) {}
  // 兜底：部分站点 class 为空，则从 videolist 的 list 里去重 type_name/type_id
  if (!cats.length) {
    try {
      const d = await cmsGet(join(apiBase(site), { ac: 'videolist', pg: 1 }), 6000);
      const seen = {};
      (d.list || []).forEach((v) => {
        if (v && v.type_name != null && v.type_id != null && !seen[v.type_name]) {
          seen[v.type_name] = 1;
          cats.push({ id: v.type_id, name: String(v.type_name), pid: v.type_id_1 != null ? v.type_id_1 : 0 });
        }
      });
    } catch (e) {}
  }
  state.catList[site.key] = cats;
  return cats;
}

async function typeMap(site) {
  if (state.typeMap[site.key]) return state.typeMap[site.key];
  const map = {};
  const cats = await fetchCats(site);
  cats.forEach((c) => { map[c.name] = c.id; });
  state.typeMap[site.key] = map;
  return map;
}

// 取某分类的 type_id：优先用配置 categories 里的名字精确匹配，再尝试别名/包含匹配
function resolveTid(site, name) {
  const cats = state.catList[site.key] || [];
  let c = cats.find((x) => x.name === name);
  if (c) return c.id;
  // 去括号与空白后再匹配
  const norm = (s) => String(s).replace(/[（(].*?[)）]/g, '').replace(/\s+/g, '').trim();
  c = cats.find((x) => norm(x.name) === norm(name));
  if (c) return c.id;
  c = cats.find((x) => norm(x.name).indexOf(norm(name)) >= 0 || norm(name).indexOf(norm(x.name)) >= 0);
  return c ? c.id : null;
}

// ---------- views ----------
function setView(v) {
  if (state.view === 'live' && v !== 'live') {
    try { liveStop(); } catch (e) {}
    // v1.12：清理直播页的 resize 监听与 ResizeObserver
    try { if (liveState._cleanup) { liveState._cleanup(); liveState._cleanup = null; } } catch (e) {}
  }
  state.view = v;
  // v1.23：离开首页即停后台追剧检查；回到首页按 6h 周期恢复
  followOnViewChange();
  $$('.tab').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  if (state.shellMode && v !== 'home') {
    $('#content').innerHTML = '<div class="empty">尚未导入影视接口。<br>请点击左下角「导入订阅」后即可使用' +
      esc({ search: '搜索', live: '直播', favorite: '收藏', history: '历史' }[v] || '该功能') + '。</div>';
    return;
  }
  if (v === 'home') renderHome();
  else if (v === 'search') renderSearch();
  else if (v === 'live') renderLive();
  else if (v === 'follow') renderFollow();
  else if (v === 'favorite') renderStore('favorite');
  else if (v === 'history') renderStore('history');
}

// 并发探测所有 CMS 站点，返回按响应速度排序的可用站点列表
// 整体加 8 秒上限：个别站挂起时不能拖住整个测速（主进程重试会让单次最长 15s）
async function probeAllSites(excludeKey) {
  const cands = state.sites.filter((s) => isCMS(s) && (!excludeKey || s.key !== excludeKey));
  const out = [];
  await Promise.race([
    Promise.all(cands.map(async (s) => {
      const t0 = Date.now();
      try {
        const d = await cmsGet(join(apiBase(s), { ac: 'videolist', pg: 1 }), 5000);
        if (d && (d.list || []).length) out.push({ site: s, ms: Date.now() - t0, n: (d.list || []).length });
      } catch (e) {}
    })),
    new Promise((r) => setTimeout(r, 8000)),
  ]);
  out.sort((a, b) => a.ms - b.ms);
  return out;
}

// 找一个健康的备用站（当前站失效时用）
async function findHealthySite(currentSite) {
  try {
    const list = await probeAllSites(currentSite && currentSite.key);
    return list[0] || null;
  } catch (e) { return null; }
}

// 多站竞速：选出参与竞速的站点（当前站优先，再按配置顺序补 2 个）
const RACE_MAX = 3;
function pickRacers(currentSite) {
  const list = [];
  if (currentSite && isCMS(currentSite)) list.push(currentSite);
  for (const s of state.sites) {
    if (list.length >= RACE_MAX) break;
    if (!isCMS(s)) continue;
    if (list.some((x) => x.key === s.key)) continue;
    list.push(s);
  }
  return list;
}

// 竞速：返回第一个「成功且有数据」的结果
// 注意：早期版本在 6s 就放弃并丢弃了已发出的请求，导致本来 7s 就能成功的站
// 被丢掉、进而走「降级→重新探测→重新加载」的冗长路径（实测 12s+）。
// 现在改为：超时时间与单站请求超时对齐（12s），期间任何站先回先用。
function raceFirst(entries, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    let pending = entries.length;
    let lastFail = null;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(lastFail || { ok: false, slow: true });
    }, timeoutMs);
    entries.forEach((e) => {
      e.p.then((r) => {
        if (settled) return;
        if (r && r.ok && r.d && (r.d.list || []).length) {
          settled = true;
          clearTimeout(timer);
          resolve(r);
          return;
        }
        lastFail = r || lastFail;
      }).catch(() => {});
    });
    // 全部失败时立即返回失败结果，不必等满 timeout
    const check = () => {
      if (settled) return;
      pending--;
      if (pending <= 0) {
        settled = true;
        clearTimeout(timer);
        resolve(lastFail || { ok: false, slow: true });
      }
    };
    entries.forEach((e) => e.p.then(check, check));
  });
}

// 自动挑一个最快的可用站点并切换过去
async function autoPickSite() {
  const btn = $('#btnAutoSite');
  if (btn) { btn.disabled = true; btn.textContent = '检测中…'; }
  const list = await probeAllSites();
  if (!list.length) {
    toast('所有采集站当前都不可用，请稍后重试');
    if (btn) { btn.disabled = false; btn.textContent = '🔄 自动切换可用站点'; }
    return;
  }
  const best = list[0].site;
  state.site = best;
  renderSites();
  renderHome();
  toast('已切换到 ' + best.name + '（' + list[0].ms + 'ms）');
}

// ---------- TV-style home ----------
let bannerTimer = null;
let bannerItems = [];
let bannerIdx = 0;
let homeToken = 0;          // 防止切换站点时旧请求回写覆盖新页面
let homeCache = {};         // siteKey -> {items, at} 首页内容缓存（减少重复请求）

function renderHome() {
  const s = state.site;
  const c = $('#content');
  if (state.shellMode) { renderShell(); return; }
  if (!s || !isCMS(s)) { c.innerHTML = '<div class="empty">请从左侧选择一个 CMS 采集站</div>'; return; }
  if (bannerTimer) { clearInterval(bannerTimer); bannerTimer = null; }
  const cats = s.categories || [];
  c.innerHTML =
    '<div id="banner" class="banner"><div class="binfo"><div class="btitle"><span class="spinner"></span>正在加载首页…</div></div></div>' +
    '<div id="catBar" class="cat-bar"></div>' +
    '<div id="tvRows"><div class="tv-row"><div class="row-head"><span class="bar"></span><h3>最近更新</h3></div>' +
    '<div class="hscroll"><div class="empty"><span class="spinner"></span>加载中…</div></div></div></div>';
  loadHomeData(s, cats);
}

// 首页：分类与视频列表并发拉取（ac=list 一次即可同时拿到 class + list），
// 避免原来“先 videolist 再 ac=list”的两次串行等待。
async function loadHomeData(siteParam, catsParam) {
  let site = siteParam;
  let cats = catsParam;
  const token = ++homeToken;
  const c = $('#content');
  const cached = homeCache[site.key];
  // 缓存 5 分钟内直接秒开，后台静默刷新
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
    buildBanner(site, cached.items.slice(0, 8));
    bindCatBar(site, cats, cached.items, cached.first);
    renderTVRows(site, cached.items, cached.first);
    refreshHomeInBackground(site, cats, token);
    return;
  }
  // 骨架屏：立刻给出视觉反馈，不让用户盯空白
  $('#tvRows').innerHTML = '<div class="tv-row"><div class="row-head"><span class="bar"></span><h3>最近更新</h3></div>' +
    '<div class="hscroll"><div class="skel-grid">' +
    Array.from({ length: 8 }, () => '<div class="skel-card"><div class="skel-img"></div><div class="skel-line"></div></div>').join('') +
    '</div></div></div>';
  $('#catBar').innerHTML = '<div class="cat-pill on">🔥全部</div>' +
    Array.from({ length: 7 }, () => '<div class="cat-pill skel-pill"></div>').join('');

  let base = apiBase(site);
  // 第一步：只等视频列表，先把海报行渲染出来（用户马上能看到内容）
  // 采集站普遍不稳定（实测同一站 0.4s~14s 波动），因此并发请求 2~3 个候选站，
  // 谁先返回就用谁 —— 相当于「多站竞速」，避免被单个慢站拖住。
  const racers = pickRacers(site);          // [当前站, 备选站...]
  const listPromise = raceFirst(racers.map((s) => ({
    site: s,
    p: cmsGet(join(apiBase(s), { ac: 'videolist', pg: 1 }), 8000)
      .then((d) => ({ ok: true, d, site: s })).catch((e) => ({ ok: false, e, site: s })),
  // 硬超时必须 >= 单站请求的最坏耗时（cmsGet 10s + 主进程重试二次 5s = 15s），
// 否则会把「已经发出、只是慢」的站白白丢弃，再走一遍降级流程（实测 12s → 18s）。
})), 10000);
  const listRes = await listPromise;

  // 若最终用的是备选站，把当前站也切过去（保持界面与数据一致）
  if (listRes && listRes.ok && listRes.site && listRes.site.key !== site.key) {
    state.site = listRes.site;
    site = listRes.site;
    cats = site.categories || [];
    base = apiBase(site);
    renderSites();
    toast('「' + listRes.site.name + '」响应更快，已自动切换');
  }

  // 第二步：分类并发拉取。实测部分站点 ac=list 会挂起到 12s+，
  // 因此给分类单独设较短超时，失败也不影响首页内容展示。
  // v1.14：分类超时收紧到 3.5s（实测量子站 ac=list 要 4s+，但视频列表 0.9s 就好；
  // 分类栏有骨架占位 + 从视频反推的兜底，不该让它拖住首屏）。
  const catPromise = cmsGet(join(apiBase(site), { ac: 'list' }), 3500)
    .then((d) => d).catch(() => null);

  if (token !== homeToken) return;   // 用户已切换站点，丢弃本次结果

  const first = { list: [] };
  if (listRes && listRes.ok) {
    first.list = listRes.d.list || [];
    first.total = listRes.d.total;
  }
  const items = first.list || [];
  if (!items.length && listRes && !listRes.ok) {
    // 站点故障或响应过慢：先自动探测其它站点能否用，直接切到可用的
    $('#tvRows').innerHTML = '<div class="empty"><span class="spinner"></span>正在探测其它可用采集站…</div>';
    $('#catBar').innerHTML = '';
    const alt = await findHealthySite(site);
    if (alt && alt.site && alt.site.key !== site.key) {
      state.site = alt.site;
      renderSites();
      renderHome();
      toast('「' + site.name + '」不可用，已自动切换到 ' + alt.site.name + '（' + alt.ms + 'ms）');
      return;
    }
    // 所有站都不可用：给出可操作提示
    const slow = listRes.slow;
    $('#tvRows').innerHTML = '<div class="empty">' + (slow ? '「' + esc(site.name) + '」响应较慢，已等待 8 秒仍未返回内容'
      : '「' + esc(site.name) + '」加载失败：' + esc(listRes.e && listRes.e.message || '网络异常')) +
      '<br><span class="muted">当前所有采集站都暂时不可用，可稍后重试</span>' +
      '<br><button id="btnRetryHome" class="mini-btn" style="margin-top:12px;margin-right:8px">↻ 重试本站</button>' +
      '<button id="btnAutoSite" class="mini-btn" style="margin-top:12px">🔄 重新探测可用站点</button></div>';
    $('#catBar').innerHTML = '';
    const rb = $('#btnRetryHome');
    if (rb) rb.onclick = () => { delete homeCache[site.key]; renderHome(); };
    const ab = $('#btnAutoSite');
    if (ab) ab.onclick = () => autoPickSite();
    return;
  }
  homeCache[site.key] = { items, first, at: Date.now() };
  saveLS('ms_last_site', site.key);   // 记住成功加载的站，下次启动直接用
  if (state.settings) saveSettings({ lastSite: site.key });
  buildBanner(site, items.slice(0, 8));
  renderTVRows(site, items, first);
  // 分类栏先给占位，拿到后填充
  $('#catBar').innerHTML = '<div class="cat-pill on">🔥全部</div>' +
    Array.from({ length: 7 }, () => '<div class="cat-pill skel-pill"></div>').join('');

  const catRes = await catPromise;
  if (token !== homeToken) return;
  let cats2 = [];
  if (catRes) {
    const arr = catRes.class || catRes.type || [];
    (Array.isArray(arr) ? arr : Object.values(arr)).forEach((x) => {
      if (x && x.type_name != null && x.type_id != null) {
        cats2.push({ id: x.type_id, name: String(x.type_name), pid: x.type_pid != null ? x.type_pid : 0 });
      }
    });
  }
  // v1.14：去掉同步重试（旧版首轮 5s 超时后再等 6s retry，最坏 11s 才出分类栏）。
  // 分类拿不到时直接用下面「从视频列表反推」的兜底，秒级填充；
  // 后台刷新会补回真实分类，用户无感。
  // 兜底：从视频列表里的 type_name/type_id 反推
  if (!cats2.length && items.length) {
    const seen = {};
    items.forEach((v) => {
      if (v && v.type_name != null && v.type_id != null && !seen[v.type_name]) {
        seen[v.type_name] = 1;
        cats2.push({ id: v.type_id, name: String(v.type_name), pid: v.type_id_1 != null ? v.type_id_1 : 0 });
      }
    });
  }
  state.catList[site.key] = cats2;
  const map = {};
  cats2.forEach((x) => { map[x.name] = x.id; });
  state.typeMap[site.key] = map;
  bindCatBar(site, cats, items, first);
}

// 后台静默刷新缓存，不打断当前界面。
// v1.14：加冷却锁——缓存命中时用户可能来回切页，旧版每次命中都发一个后台请求，
// 短时间内叠好几个。3 分钟内同一站只刷一次，且用 in-flight 标记防并发重入。
refreshHomeInBackground._last = {};
refreshHomeInBackground._inflight = {};
async function refreshHomeInBackground(site, cats, token) {
  const key = site.key;
  const now = Date.now();
  if (refreshHomeInBackground._inflight[key]) return;
  if (now - (refreshHomeInBackground._last[key] || 0) < 3 * 60 * 1000) return;
  refreshHomeInBackground._last[key] = now;
  refreshHomeInBackground._inflight[key] = true;
  try {
    const base = apiBase(site);
    const d = await cmsGet(join(base, { ac: 'videolist', pg: 1 }), 8000);
    if (token !== homeToken) return;
    const items = d.list || [];
    if (items.length) homeCache[site.key] = { items, first: d, at: Date.now() };
  } catch (e) {
    // 刷新失败时清掉冷却，下次还能重试
    delete refreshHomeInBackground._last[key];
  } finally {
    delete refreshHomeInBackground._inflight[key];
  }
}

function buildBanner(site, items) {
  const box = $('#banner'); if (!box) return;
  if (bannerTimer) { clearInterval(bannerTimer); bannerTimer = null; }
  const picks = items.filter((v) => v.vod_pic && /^https?:/i.test(v.vod_pic)).slice(0, 6);
  if (!picks.length) {
    box.innerHTML = '<div class="binfo"><span class="btag">影视舱</span><div class="btitle">' + esc(site.name) + '</div>' +
      '<div class="bdesc">该站首页暂未返回可展示的横幅图片，可点下方分类或使用搜索找片。</div></div>';
    return;
  }
  bannerItems = picks; bannerIdx = 0;
  box.innerHTML = picks.map((v, i) =>
    '<div class="bslide" data-i="' + i + '" style="position:absolute;inset:0;background-image:url(' + esc(v.vod_pic) + ');' +
    'background-size:cover;background-position:center;opacity:' + (i === 0 ? 1 : 0) + ';transition:opacity .6s;"></div>').join('') +
    '<button class="bnav bprev">‹</button><button class="bnav bnext">›</button>' +
    '<div class="binfo"><span class="btag">热播推荐</span><div class="btitle" id="bTitle"></div><div class="bdesc" id="bDesc"></div><div class="bplay">▶ 立即观看</div></div>' +
    '<div class="bdot" id="bDot">' + picks.map((_, i) => '<i class="' + (i === 0 ? 'on' : '') + '" data-i="' + i + '"></i>').join('') + '</div>';
  // 横幅图同样可能超时，加失败降级
  $$('.bslide', box).forEach((el) => {
    const url = (el.style.backgroundImage || '').replace(/^url\(["']?/, '').replace(/["']?\)$/, '');
    if (!url) return;
    const probe = new Image();
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return; settled = true;
      el.classList.add('img-bad'); el.style.backgroundImage = '';
    }, 8000);
    probe.onload = () => { if (!settled) { settled = true; clearTimeout(timer); } };
    probe.onerror = () => { if (!settled) { settled = true; clearTimeout(timer); el.classList.add('img-bad'); el.style.backgroundImage = ''; } };
    probe.src = url;
  });
  function show(i) {
    bannerIdx = (i + picks.length) % picks.length;
    $$('.bslide', box).forEach((el, k) => el.style.opacity = (k === bannerIdx ? 1 : 0));
    $$('#bDot i', box).forEach((el, k) => el.classList.toggle('on', k === bannerIdx));
    const v = picks[bannerIdx];
    $('#bTitle', box).textContent = v.vod_name || '';
    $('#bDesc', box).textContent = (v.vod_content || '').replace(/<[^>]+>/g, '').slice(0, 110) || (v.vod_remarks || '') || v.vod_class || '';
  }
  show(0);
  $('.bprev', box).onclick = (e) => { e.stopPropagation(); show(bannerIdx - 1); };
  $('.bnext', box).onclick = (e) => { e.stopPropagation(); show(bannerIdx + 1); };
  $$('#bDot i', box).forEach((el) => { el.onclick = (e) => { e.stopPropagation(); show(+el.dataset.i); }; });
  box.onclick = () => { const v = picks[bannerIdx]; if (v) openDetail(site, v.vod_id, v.vod_name); };
  bannerTimer = setInterval(() => show(bannerIdx + 1), 5000);
}

async function bindCatBar(site, cats, items, first) {
  const bar = $('#catBar'); if (!bar) return;
  // 分类自适应：以站点 ac=list 返回的真实分类（class 字段）为准。
  // 配置里写死的 categories 只作排序参考，绝不直接当分类名展示 —— 名字与站点
  // 的 type_name 不一致时会出现「点了没数据」的死标签。
  const real = state.catList[site.key] || [];
  if (!real.length) {
    bar.innerHTML = '<div class="muted" style="padding:10px">该站未返回可展示分类，可用顶部搜索找片</div>';
    return;
  }

  // 1) 父类（有子类的）在前，无子类的在后；同级保持站点返回顺序
  const hasChild = (c) => real.some((x) => String(x.pid) === String(c.id));
  const parents = real.filter((c) => hasChild(c));
  const leaves = real.filter((c) => !hasChild(c));
  // 2) 配置里声明的分类优先（按配置顺序），其余按站点顺序
  const prefer = (cats || []).map((n) => real.find((c) => c.name === n)).filter(Boolean);
  const ordered = [];
  const push = (c) => { if (c && !ordered.some((x) => String(x.id) === String(c.id))) ordered.push(c); };
  prefer.forEach(push);
  parents.forEach(push);
  leaves.forEach(push);

  // 常用分类：用户点名的几类 + 配置里声明的分类，保证「全部/电影/连续剧/综艺/动漫/短剧」都在
  const COMMON = ['全部', '电影', '连续剧', '电视剧', '综艺', '动漫', '短剧', '纪录片', '体育赛事'];
  const common = [];
  const pushC = (c) => { if (c && !common.some((x) => String(x.id) === String(c.id))) common.push(c); };
  COMMON.forEach((n) => {
    if (n === '全部') { pushC({ id: null, name: '全部' }); return; }
    // 优先精确匹配站点真实分类名；找不到就用归组表反查（父类名一致即可）
    const hit = real.find((c) => c.name === n);
    if (hit) pushC(hit);
  });
  prefer.forEach(pushC);
  // 再补齐其余真实分类（用户可展开查看）
  ordered.forEach((c) => pushC(c));

  const COMMON_MAX = 12;
  const shown = common.slice(0, COMMON_MAX);
  const rest = common.slice(COMMON_MAX);
  state.catExpanded = false;

  const pillHTML = (p, i) =>
    '<div class="cat-pill' + (p.name === '全部' ? ' on' : '') + '" data-cat="' + esc(p.name === '全部' ? '' : p.name) +
    '" data-tid="' + esc(p.id || '') + '"' + (p.name === '全部' ? ' data-all="1"' : '') + '>' +
    (p.name === '全部' ? '🔥' : '') + esc(p.name) + '</div>';

  bar.innerHTML = shown.map(pillHTML).join('') +
    (rest.length ? '<div class="cat-pill more" id="catMoreToggle">更多 ' + rest.length + ' 个 ⌄</div>' : '');
  if (rest.length) {
    $('#catMoreToggle', bar).onclick = () => {
      state.catExpanded = !state.catExpanded;
      if (state.catExpanded) {
        bar.innerHTML = common.map(pillHTML).join('') +
          '<div class="cat-pill more" id="catMoreToggle">收起 ⌃</div>';
      } else {
        bar.innerHTML = shown.map(pillHTML).join('') +
          '<div class="cat-pill more" id="catMoreToggle">更多 ' + rest.length + ' 个 ⌄</div>';
      }
      bindCatPills(site, cats, items, first);
    };
  }
  bindCatPills(site, cats, items, first);
}

// 绑定分类标签点击（展开/收起后需要重新绑定）
function bindCatPills(site, cats, items, first) {
  const bar = $('#catBar'); if (!bar) return;
  $$('.cat-pill', bar).forEach((el) => {
    if (el.classList.contains('more')) return;   // 「更多」只负责展开/收起
    el.onclick = async () => {
    $$('.cat-pill', bar).forEach((x) => x.classList.remove('on'));
    el.classList.add('on');
    const cat = el.dataset.cat;
    if (!cat) {
      // 「全部」：有首页数据就平铺展示；没有就直接进入完整的全部资源列表
      if (items && items.length) { renderTVRows(site, items, first); return; }
      openCategory('__all__');
      return;
    }
    const box = $('#tvRows');
    box.innerHTML = '<div class="tv-row"><div class="row-head"><span class="bar"></span><h3>' + esc(cat) + '</h3>' +
      '<span class="more" id="catMore">更多 ›</span></div><div class="hscroll"><div class="empty"><span class="spinner"></span>加载中…</div></div></div>';
    const tid = el.dataset.tid || resolveTid(site, cat);
    try {
      // 用按名聚合的方式取：父类自身无数据时自动展开子类（不影响原有精确匹配）
      const list = await fetchCategoryByName(site, cat, tid);
      if (!list.length && tid == null) {
        $('.hscroll', box).innerHTML = '<div class="empty">分类「' + esc(cat) + '」在当前站点无对应 type_id，请换其它分类或使用搜索。</div>';
        return;
      }
      $('.hscroll', box).innerHTML = list.length
        ? list.map(posterHTML).join('')
        : '<div class="empty">该分类暂无数据<br><span class="muted" style="font-size:12px">可试试其它站点或用搜索</span></div>';
      bindPosters($('.hscroll', box), site);
      $('#catMore').onclick = () => openCategory(cat, tid);
    } catch (e) { $('.hscroll', box).innerHTML = '<div class="empty">加载失败：' + esc(e.message) + '</div>'; }
    };
  });
}

// ---- 父类语义归组表 ----------------------------------------------------
// 苹果 CMS 站点的「电影/连续剧/综艺/动漫/短剧」是**父类**，用 t=<父类id> 查询
// 自身 total 恒为 0，真实内容全在子类里。要让这几个入口有资源，必须把父类
// 展开成一组语义相关的子类再聚合。
// 注意：这是**叠加**机制 —— 站点若真的给父类返回数据，仍优先用父类自己的数据。
const PARENT_GROUPS = [
  { parent: '连续剧', kids: ['国产剧', '大陆剧', '港澳剧', '香港剧', '台剧', '台湾剧', '日剧', '韩剧', '泰剧', '欧美剧', '欧美', '海外剧', '美剧', '英剧', '古装仙侠', '仙侠', '现代都市', '都市', '穿越年代', '穿越', '言情总裁', '重生民国', '反转爽剧', '脑洞悬疑', '悬疑', '战争', '军旅', '职场', '校园', '剧情', '连续剧', '剧集'] },
  // v1.20：实测「闪电影视」59 个分类全是顶级（type_pid 全空），父类叫「电视剧」而非「连续剧」，
  // 两者语义相同 → 补同一套 kids，避免电视剧入口因名字对不上而空。
  { parent: '电视剧', kids: ['国产剧', '大陆剧', '港澳剧', '香港剧', '台剧', '台湾剧', '日剧', '韩剧', '泰剧', '欧美剧', '欧美', '海外剧', '美剧', '英剧', '古装仙侠', '仙侠', '现代都市', '都市', '穿越年代', '穿越', '言情总裁', '重生民国', '反转爽剧', '脑洞悬疑', '悬疑', '战争', '军旅', '职场', '校园', '剧情', '连续剧', '剧集'] },
  { parent: '剧集', kids: ['国产剧', '大陆剧', '港澳剧', '香港剧', '台剧', '台湾剧', '日剧', '韩剧', '泰剧', '欧美剧', '海外剧', '美剧', '剧情', '剧集'] },
  { parent: '电影', kids: ['动作片', '喜剧片', '爱情片', '科幻片', '科幻', '恐怖片', '剧情片', '战争片', '纪录片', '伦理片', '犯罪片', '悬疑片', '动画片', '国语片', '粤语片', '电影'] },
  { parent: '综艺', kids: ['大陆综艺', '日韩综艺', '港台综艺', '欧美综艺', '综艺'] },
  { parent: '动漫', kids: ['中国动漫', '日本动漫', '欧美动漫', '动漫电影', '国漫', '日漫', '欧美漫', '动画', '动漫'] },
  { parent: '动漫电影', kids: ['动漫电影', '动画', '国漫', '日漫'] },
  { parent: '短剧', kids: ['短剧', '爽文短剧', '擦边短剧', '逆袭短剧', '都市短剧', '甜宠短剧', '漫剧', 'AI漫剧', 'AI短剧'] },
  { parent: '漫剧', kids: ['漫剧', 'AI漫剧', '动态漫', '动漫短剧'] },
  { parent: '纪录片', kids: ['纪录片', '记录片', '纪实', '人文'] },
  { parent: '体育赛事', kids: ['体育赛事', '足球', '篮球', '台球', '网球', '羽毛球', '其他赛事'] },
  { parent: '预告片', kids: ['预告片'] },
];

// v1.20：父类名的语义提示词 —— 用于在「扁平分类」的站上找同类兄弟。
// 例：父类叫「电视剧」，兄弟是 国产剧/韩剧/日剧…（都含「剧」），与 type_pid 无关。
function parentNameHint(name) {
  const n = String(name || '');
  if (n.indexOf('综艺') >= 0) return '综艺';
  if (n.indexOf('动漫') >= 0) return '动漫';
  if (n.indexOf('短剧') >= 0) return '短剧';
  if (n.indexOf('漫剧') >= 0) return '漫剧';
  if (n.indexOf('剧') >= 0) return '剧';
  if (n.indexOf('影') >= 0) return '影';
  if (n.indexOf('纪录片') >= 0) return '纪录';
  return '';
}

// 把某分类名解析成「要聚合的 type_id 列表」。
// v1.20：改成四路候选并集，因为实测站点的 type_pid 层级极不可靠——
//   闪电影视 59 个分类全是顶级（type_pid 空），红牛是 44 个且主站接口会限流，
//   原先只靠「PARENT_GROUPS 名字精确匹配」+「pid 直系子类」必然取不到「电视剧」的资源。
//   1) 站点真实子孙链（递归 type_pid，最多 2 层）
//   2) 语义表精确名匹配（PARENT_GROUPS）
//   3) 启发式兄弟（父类含「剧」→ 同站所有含「剧」的分类）
//   4) 兜底：该站前 16 个分类（配合够数早停，成本可控）
function resolveCatTids(site, name, ownTid) {
  const real = state.catList[site.key] || [];
  const out = [];
  const push = (id) => {
    if (id == null) return;
    const s = String(id);
    if (!out.some((x) => String(x) === s)) out.push(id);
  };
  // 父类自身排最前（站点若真给它数据，优先用自己的）
  if (ownTid != null) push(ownTid);
  // 1) 真实子孙链
  if (ownTid != null) {
    const kids = real.filter((c) => String(c.pid) === String(ownTid));
    kids.forEach((k) => {
      push(k.id);
      real.forEach((g) => { if (String(g.pid) === String(k.id)) push(g.id); });
    });
  }
  // 2) 语义表精确名
  const grp = PARENT_GROUPS.find((g) => g.parent === name);
  if (grp) {
    grp.kids.forEach((k) => real.forEach((c) => { if (String(c.name) === k) push(c.id); }));
  }
  // 3) 启发式兄弟
  const hint = parentNameHint(name);
  if (hint) {
    real.forEach((c) => {
      const n = String(c.name);
      if (n === name) return;
      if (hint === '剧') {
        // 「剧」类里排除动画/综艺/短剧等语义完全不同的分支，避免把一堆无关分类拉进来
        if (/短剧|漫剧|动漫|综艺/.test(n)) return;
        if (n.indexOf('剧') >= 0) push(c.id);
      } else if (n.indexOf(hint) >= 0) {
        push(c.id);
      }
    });
  }
  // 4) 兜底：站内前 16 个分类
  if (!out.length) real.slice(0, 16).forEach((c) => push(c.id));
  return out;
}

// v1.14：并发受限的子分类聚合 —— 旧版一次并发 20 个子分类请求，
// 既容易触发采集站限流，又要等满最慢的 6s（Promise.all 木桶效应）。
// 改为：并发上限 6，按到达顺序收集，拿到 enough 条就提前 resolve（不再等剩余请求）。
// 注：已发出的请求无法取消，但结果不再阻塞渲染；它们会在超时后自然结束。
async function fetchChildrenCapped(site, ids, enough, timeoutMs) {
  const out = [];
  const seen = new Set();
  let cursor = 0, settled = 0;
  const total = ids.length;
  return new Promise((resolve) => {
    if (!total) return resolve(out);
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(out); } };
    // v1.20：总兜底放宽到 timeoutMs+1.5s。实测采集站单个分类请求要 0.5~7s，
    // 原来 6.5s 的兜底会在慢站上"一个都没回来"就返回空列表（表现为分类无资源）。
    let timer = setTimeout(finish, (timeoutMs || 6000) + 1500);   // 总兜底
    // v1.20：并发 6 → 4，并在发请求之间错峰 80ms。
    // 实测闪电影视对并发敏感：6 路并发会被限流，导致「所有候选一起失败、分类空」。
    const worker = async () => {
      while (!done && cursor < total) {
        const id = ids[cursor++];
        try {
          const d = await cmsGet(join(apiBase(site), { ac: 'videolist', t: id, pg: 1 }), timeoutMs || 6000);
          const arr = Array.isArray(d.list) ? d.list : [];
          for (const v of arr) {
            const k = (v.vod_id != null ? v.vod_id : '') + '|' + (v.vod_name || '');
            if (seen.has(k)) continue;
            seen.add(k); out.push(v);
            if (enough && out.length >= enough) break;
          }
        } catch (e) {}
        settled++;
        if ((enough && out.length >= enough) || settled >= total) {
          clearTimeout(timer); finish(); return;
        }
        // 错峰：避免同一瞬间打出一串请求触发站方限流
        await new Promise((r) => setTimeout(r, 80));
      }
    };
    for (let i = 0; i < Math.min(4, total); i++) worker();
  });
}

// v1.23：聚合分类不能翻页 → 全量加载所有子分类，不截断、不提前结束。
// 每完成一个子分类就回调 onBatch(batch)，由调用方渐进追加到页面，用户可边加载边滚轮下滑查看。
async function fetchChildrenAll(site, ids, timeoutMs, onBatch) {
  const total = ids.length;
  const out = [];
  const seen = new Set();
  const one = timeoutMs || 9000;
  let cursor = 0, done = 0, finished = false;
  const limit = Math.min(150000, Math.ceil(total / 4) * (one + 500) + 4000);
  return new Promise((resolve) => {
    if (!total) return resolve({ list: out, done: 0, total: 0, timedOut: false });
    const timer = setTimeout(() => {
      finished = true;
      resolve({ list: out, done, total, timedOut: true });
    }, limit);
    const worker = async () => {
      while (!finished && cursor < total) {
        const id = ids[cursor++];
        try {
          const d = await cmsGet(join(apiBase(site), { ac: 'videolist', t: id, pg: 1 }), one);
          const arr = Array.isArray(d.list) ? d.list : [];
          const batch = [];
          for (const v of arr) {
            const k = (v.vod_id != null ? v.vod_id : '') + '|' + (v.vod_name || '');
            if (seen.has(k)) continue;
            seen.add(k); out.push(v); batch.push(v);
          }
          if (batch.length && onBatch) onBatch(batch);
        } catch (e) {}
        done++;
        if (done >= total) {
          finished = true; clearTimeout(timer);
          resolve({ list: out, done, total, timedOut: false });
          return;
        }
        await new Promise((r) => setTimeout(r, 80));
      }
    };
    for (let i = 0; i < Math.min(4, total); i++) worker();
  });
}

// v1.23：把全量聚合结果渐进追加到分类页，只绑定新增节点（不重建已有海报，避免闪烁/重复加载图片）
async function renderAggregatedAll(site, tids, listBox, pager, label) {
  const merged = [];
  const seen = new Set();
  const paint = (batch) => {
    const fresh = [];
    for (const v of batch) {
      const k = (v.vod_id != null ? v.vod_id : '') + '|' + (v.vod_name || '');
      if (seen.has(k)) continue;
      seen.add(k); merged.push(v); fresh.push(v);
    }
    if (!fresh.length) return;
    if (listBox) {
      const empty = $$('.empty', listBox)[0];
      if (empty) listBox.innerHTML = '';
      const before = listBox.children.length;
      listBox.insertAdjacentHTML('beforeend', fresh.map(posterHTML).join(''));
      const added = Array.from(listBox.children).slice(before);
      bindPosters({ querySelectorAll: (sel) => {
        const out = [];
        added.forEach((el) => {
          if (el.matches && el.matches(sel)) out.push(el);
          Array.prototype.push.apply(out, el.querySelectorAll(sel));
        });
        return out;
      } }, site);
    }
    if (pager) pager.innerHTML = '<div class="muted">' + esc(label) + ' · 已加载 ' + merged.length + ' 部，滚轮下滑查看…</div>';
  };
  const res = await fetchChildrenAll(site, tids || [], 9000, paint);
  if (!merged.length) {
    if (listBox) listBox.innerHTML = '<div class="empty">该分类暂无数据<br><span class="muted">已尝试全部 ' + (tids || []).length + ' 个子分类</span></div>';
    if (pager) pager.innerHTML = '';
  } else if (pager) {
    pager.innerHTML = '<div class="muted">' + esc(label) + ' · 已全量加载 ' + merged.length + ' 部（' +
      res.done + '/' + res.total + ' 个子分类' + (res.timedOut ? '，部分超时' : '') + '）· 滚轮下滑查看</div>';
  }
  return merged;
}

// 取分类资源：父类(type_pid=0且有子类)本身常无数据，聚合其子类；否则直接取该 type_id
// v1.20：父类无数据时不再只找「pid 直系子类」，改用 resolveCatTids 的四路通用候选
// （实测多个站分类是扁平的，pid 全空 → 原逻辑必然拿不到资源）。
// v1.22：返回分页信息，而不是只丢回一个数组。此前 loadCategoryPage 拿不到 pagecount/total，
// 具体分类页（点「更多」进入、带 tid）干脆不渲染翻页按钮 → 用户看到「有的分类不能翻页」。
async function fetchCategoryPage(site, tid, pg, full) {
  pg = pg || 1;
  const d = await cmsGet(join(apiBase(site), { ac: 'videolist', t: tid, pg }), 9000);
  let list = d.list || [];
  if (list.length) {
    return {
      list,
      pagecount: Number(d.pagecount || 1) || 1,
      total: Number(d.total || 0) || 0,
      aggregated: false,
    };
  }
  // 父类自身无数据 → 展开子类聚合（这种结果不是分页数据，不能给「下一页」）
  const catName = (state.catList[site.key] || []).find((c) => String(c.id) === String(tid));
  const children = resolveCatTids(site, catName ? catName.name : '', tid)
    .filter((x) => String(x) !== String(tid));
  // v1.23：分类页全量模式下不截断，把全部子类交给 renderAggregatedAll 渐进加载
  if (children.length && full) {
    return { list: [], pagecount: 1, total: 0, aggregated: true, tids: children };
  }
  if (children.length) {
    list = await fetchChildrenCapped(site, children.slice(0, 24), 40, 9000);
  }
  return { list, pagecount: 1, total: list.length, aggregated: true, tids: children };
}
// 兼容旧调用者（fetchCategoryByName 只要数组）
async function fetchCategoryList(site, tid, pg) {
  return (await fetchCategoryPage(site, tid, pg)).list;
}

// v1.20：分类结果内存缓存（5 分钟 TTL）。
// 采集站对频繁请求会限流（实测连打十几个分类请求后 ac=list 只返回 9 个甚至失败），
// 用户在应用里反复进出同一分类时复用缓存，可大幅降低打站压力。
const CAT_CACHE_TTL = 5 * 60 * 1000;
function catCacheKey(site, name, tid) {
  return String((site && site.key) || '') + '|' + String(name || '') + '|' + String(tid == null ? '' : tid);
}
function catCacheGet(key) {
  const c = (state.catCache || {})[key];
  if (!c) return null;
  if (Date.now() - c.at > CAT_CACHE_TTL) { delete state.catCache[key]; return null; }
  return c.list || null;
}
function catCachePut(key, list) {
  if (!list || !list.length) return;
  if (!state.catCache) state.catCache = {};
  state.catCache[key] = { at: Date.now(), list: list };
}

// 按分类名取资源：父类自身无数据时，自动展开成语义相关的子类并聚合。
// 这是对「精确匹配」机制的**叠加**，不改变原有匹配规则：
//   1) 先按站点的真实 type_id 精确查（父类自身有数据就用它）
//   2) 查不到 → 用 resolveCatTids 展开的子类列表并发取，合并去重
async function fetchCategoryByName(site, name, ownTid, limit) {
  limit = limit || 60;
  const ckey = catCacheKey(site, name, ownTid);
  const cached = catCacheGet(ckey);
  if (cached) return cached.slice(0, limit);
  // 1) 原有精确匹配路径
  if (ownTid != null) {
    try {
      const list = await fetchCategoryList(site, ownTid, 1);
      if (list && list.length) { catCachePut(ckey, list); return list.slice(0, limit); }
    } catch (e) {}
  }
  // 2) 父类子类聚合路径
  const tids = resolveCatTids(site, name, ownTid);
  if (!tids.length) return [];
  // v1.14：同样改为并发受限 + 够数早停，避免 24 个请求全发且等满 7s
  // v1.20：候选收到前 8 个（实测前 8 个里通常已有足够资源）、兜底放宽到 10.5s、够数降到 40
  const list = await fetchChildrenCapped(site, tids.slice(0, 8), Math.min(limit, 40), 9000);
  if (list && list.length) catCachePut(ckey, list);
  return list;
}

function renderTVRows(site, items, first) {
  const box = $('#tvRows'); if (!box) return;
  if (!items.length) { box.innerHTML = '<div class="empty">该站首页暂无数据，可尝试其它站或搜索</div>'; return; }
  const hscroll = (arr) => '<div class="hscroll">' + (arr.length ? arr.map(posterHTML).join('') : '<div class="empty">暂无数据</div>') + '</div>';
  box.innerHTML =
    '<div class="tv-row"><div class="row-head"><span class="bar"></span><h3>最近更新</h3>' +
    '<span class="more" data-more="all">更多 ›</span></div>' + hscroll(items.slice(0, 24)) + '</div>' +
    (items.length > 8 ? '<div class="tv-row"><div class="row-head"><span class="bar"></span><h3>为你推荐</h3></div>' + hscroll(items.slice(8, 32)) + '</div>' : '');
  $$('.hscroll', box).forEach((el) => bindPosters(el, site));
  const moreAll = $('[data-more="all"]', box);
  if (moreAll) moreAll.onclick = () => openCategory('__all__');
}

async function loadRecent(site) {
  const box = $('#recent'); if (!box) return;
  try {
    const d = await cmsGet(join(apiBase(site), { ac: 'videolist', pg: 1 }), 9000);
    box.innerHTML = (d.list || []).slice(0, 24).map(posterHTML).join('') || '<div class="empty">暂无数据</div>';
    bindPosters(box, site);
  } catch (e) { box.innerHTML = '<div class="empty">加载失败：' + esc(e.message) + '</div>'; }
}

function posterHTML(v) {
  // v1.23：所有海报渲染都顺手把片名喂进拼音首字母索引（本地持久化，重启仍可用）
  pyRemember(v.vod_name);
  const pic = v.vod_pic && /^https?:/i.test(v.vod_pic)
    ? '<div class="thumb" data-img="1" style="background-image:url(' + esc(v.vod_pic) + ')">' +
      '<div class="remarks">' + esc(v.vod_remarks || '') + '</div>' +
      '<span class="imgfail">加载失败</span></div>'
    : '<div class="thumb"><span class="ph">▶</span><div class="remarks">' + esc(v.vod_remarks || '') + '</div></div>';
  // v1.13.3：多站搜索结果带来源站 key，海报点击时用对应站打开详情
  const siteAttr = v.__siteKey ? ' data-sitekey="' + esc(v.__siteKey) + '"' : '';
  return '<div class="poster" data-py="' + esc(pyInitials(v.vod_name)) + '"' + siteAttr +
    ' data-id="' + esc(v.vod_id) + '" data-name="' + esc(v.vod_name) + '">' + pic +
    '<div class="pname">' + esc(v.vod_name) + '</div></div>';
}

// 图片容错：海报图 CDN 常有慢速/失效链接（实测单张可达 16s 超时），
// 一张坏图会拖住整页观感。这里给每张图加超时与失败提示，超时后自动降级为占位。
const IMG_FAIL_MS = 6000;
function watchImages(box) {
  const imgs = $$('.thumb[data-img]', box);
  if (!imgs.length) return;
  let done = 0;
  const finish = (el, ok) => {
    if (el._imgDone) return;
    el._imgDone = true;
    done++;
    if (!ok) el.classList.add('img-bad');
    if (done >= imgs.length) $$('.thumb[data-img]', box).forEach((e) => e.classList.remove('imgloading'));
  };
  imgs.forEach((el) => {
    el.classList.add('imgloading');
    const url = (el.style.backgroundImage || '').replace(/^url\(["']?/, '').replace(/["']?\)$/, '');
    if (!url) { finish(el, false); return; }
    const probe = new Image();
    let settled = false;
    const timer = setTimeout(() => { if (!settled) { settled = true; finish(el, false); } }, IMG_FAIL_MS);
    probe.onload = () => { if (!settled) { settled = true; clearTimeout(timer); finish(el, true); } };
    probe.onerror = () => { if (!settled) { settled = true; clearTimeout(timer); finish(el, false); } };
    probe.src = url;
  });
}

function bindPosters(box, site) {
  $$('.poster', box).forEach((el) => {
    // v1.13.3：海报若带 data-sitekey（多站搜索结果），用来源站而非当前站打开
    const key = el.dataset.sitekey;
    const useSite = (key && (state.sites || []).find((s) => s.key === key)) || site;
    el.onclick = () => openDetail(useSite, el.dataset.id, el.dataset.name);
    // 悬停即预取详情，点开时基本秒出
    el.onmouseenter = () => prefetchDetail(useSite, el.dataset.id);
  });
  watchImages(box);
}

// v1.20：当前站取不到该分类资源时，自动合并其它 CMS 站的结果。
// 背景：采集站本身波动大（实测光速/虎牙被劫持、量子慢、红牛会限流、闪电视限流后
// ac=list 只回 9 个分类），单站取空不代表「没有这部剧」。
// 与旧版「第一个有结果的站就换过去」不同，这里**合并最多 3 个站**的结果并去重，
// 每条带 __siteKey（点开时用来源站取详情），一个站抽风不影响其它站的内容。
async function fetchCategoryFromOtherSites(curSite, name, limit) {
  const sites = (state.sites || []).filter((s) => s && s !== curSite && isCMS(s) && !benchResting(s.key, 'discovery'));
  if (!sites.length) return { list: [], site: null, sites: [] };
  const merged = [];
  const seen = new Set();
  const used = [];
  const failed = [];
  let cursor = 0, done = false;
  return new Promise((resolve) => {
    const finish = () => {
      if (!done) {
        done = true;
        // v1.20：只有「本轮有别的站成功」时才给失败站记一次失败（沿用 v1.17 的原则，
        // 全网故障时不误伤）。连续 3 轮失败该站会进 30 分钟休息名单。
        if (used.length) failed.forEach((k) => benchFailed(k, 'discovery'));
        resolve({ list: merged, site: used[0] || null, sites: used });
      }
    };
    const timer = setTimeout(finish, 16000);   // 总兜底
    const worker = async () => {
      while (!done && cursor < sites.length && used.length < 3) {
        const s = sites[cursor++];
        try {
          await fetchCats(s);
          const tid = resolveTid(s, name);
          const list = await fetchCategoryByName(s, name, tid, 60);
          if (list && list.length) {
            list.forEach((v) => {
              const k = (v.vod_id != null ? v.vod_id : '') + '|' + (v.vod_name || '');
              if (seen.has(k)) return;
              seen.add(k);
              v.__siteKey = s.key;      // 记录来源站，点开时用对应站取详情
              merged.push(v);
            });
            used.push(s);
            if (merged.length >= (limit || 120)) { clearTimeout(timer); finish(); return; }
          } else {
            failed.push(s.key);
          }
        } catch (e) { failed.push(s.key); }
      }
      if (cursor >= sites.length) { clearTimeout(timer); finish(); }
    };
    for (let i = 0; i < Math.min(3, sites.length); i++) worker();
  });
}

async function openCategory(name, tidHint) {
  let s = state.site;
  const c = $('#content');
  const isAll = (name === '__all__');
  const title = isAll ? '全部资源' : name;
  c.innerHTML = '<div class="crumb">‹ 返回 ' + esc(s.name) + '</div>' +
    '<div class="section-title">' + esc(title) + ' <small><span class="spinner"></span>加载中…</small></div><div id="catList" class="poster-grid"></div><div id="catPager" class="pager"></div>';
  $('.crumb').onclick = renderHome;
  if (isAll) { await loadCategoryPage(s, undefined, title, 1); return; }
  let tid = tidHint || resolveTid(s, name);
  // 父类（连续剧/电视剧/综艺/动漫/短剧…）自身无数据时，展开子类聚合后再展示
  // v1.20：父类判定放宽 —— 站点里存在「同语义兄弟分类」也算父类（扁平分类站的关键修复）
  const isParent = PARENT_GROUPS.some((g) => g.parent === name)
    || (tid != null && resolveCatTids(s, name, tid).length > 1)
    || (tid == null && resolveCatTids(s, name, null).length > 0);
  if (!tid && !isParent) {
    $('#catList').innerHTML = '<div class="empty">无法解析分类「' + esc(name) + '」的 type_id。<br>该分类在当前站点不存在或接口暂不可用。<br>可尝试顶部搜索框找片。</div>';
    return;
  }
  if (isParent) {
    // v1.23：父类聚合不支持翻页 → 全量加载全部子类并渐进渲染，滚轮下滑查看
    const tids = resolveCatTids(s, name, tid);
    let list = [];
    if (tids.length) {
      if ($('#catPager')) $('#catPager').innerHTML = '<div class="muted">正在全量加载 ' + tids.length + ' 个子分类…</div>';
      list = await renderAggregatedAll(s, tids, $('#catList'), $('#catPager'), name + '（全量）');
    }
    if (!list.length) {
      // 当前站没有 → 合并其它站的结果（采集站波动是常态）
      const alt = await fetchCategoryFromOtherSites(s, name, 120);
      if (alt.list && alt.list.length) {
        list = alt.list;
        $('#catList').innerHTML = list.map(posterHTML).join('');
        bindPosters($('#catList'), s);
        if ($('#catPager')) $('#catPager').innerHTML = '<div class="muted">已合并其它站 ' + list.length + ' 部 · 滚轮下滑查看</div>';
        toast('「' + name + '」在当前站无资源，已合并「' + (alt.sites || []).map((x) => x.name).join('、') + '」的结果');
      } else {
        $('#catList').innerHTML = '<div class="empty">该分类暂无数据<br><span class="muted" style="font-size:12px">当前站与其它站都没取到，可试试顶部搜索框找片，或换个站点</span></div>';
        if ($('#catPager')) $('#catPager').innerHTML = '';
      }
    }
    return;
  }
  await loadCategoryPage(s, tid, name, 1);
}

// v1.22：所有分类页共用同一套分页控件。
function renderCatPager(pager, pg, total, totalNum, note, onChange) {
  if (!pager) return;
  const info = (note ? esc(note) + ' · ' : '') + '第 ' + pg + ' / ' + total + ' 页 · 共 ' + (totalNum || 0) + ' 部';
  pager.innerHTML = '<button id="prevPage"' + (pg <= 1 ? ' disabled' : '') + '>‹ 上一页</button>' +
    '<span class="page-info">' + info + '</span>' +
    '<button id="nextPage"' + (pg >= total ? ' disabled' : '') + '>下一页 ›</button>';
  const pv = $('#prevPage'), nv = $('#nextPage');
  if (pv) pv.onclick = () => onChange(Math.max(1, pg - 1));
  if (nv) nv.onclick = () => onChange(pg + 1);
}

async function loadCategoryPage(site, tid, name, pg) {
  pg = Math.max(1, Number(pg) || 1);
  const listBox = $('#catList'); const pager = $('#catPager');
  if (!listBox) return;
  listBox.innerHTML = '<div class="empty"><span class="spinner"></span>加载中…</div>';
  try {
    let page;
    if (tid == null) {
      // 全部：直接 videolist
      const d = await cmsGet(join(apiBase(site), { ac: 'videolist', pg }), 9000);
      page = {
        list: d.list || [],
        pagecount: Number(d.pagecount || 1) || 1,
        total: Number(d.total || 0) || 0,
        aggregated: false,
      };
    } else {
      page = await fetchCategoryPage(site, tid, pg, true);
    }
    // 翻页后回到内容区顶部，避免停在上一页的中段
    try { const c = $('#content'); if (c) c.scrollTop = 0; } catch (e) {}
    if (page.aggregated) {
      // v1.23：聚合结果不支持翻页 → 全量抓取所有子类，渐进渲染供滚轮下滑查看
      if (pager) pager.innerHTML = '<div class="muted">正在全量加载 ' + (page.tids || []).length + ' 个子分类，稍后可滚轮下滑查看…</div>';
      await renderAggregatedAll(site, page.tids || [], listBox, pager, '分类ID ' + tid + '（父类全量）');
      return;
    }
    const list = page.list || [];
    listBox.innerHTML = list.length ? list.map(posterHTML).join('') : '<div class="empty">该分类暂无数据</div>';
    bindPosters(listBox, site);
    const children = tid == null ? [] : (state.catList[site.key] || []).filter((c) => String(c.pid) === String(tid));
    const note = tid == null ? '' : '分类ID ' + tid + (children.length ? '（父类，已聚合 ' + children.length + ' 个子类）' : '');
    renderCatPager(pager, pg, page.pagecount, page.total, note, (n) => loadCategoryPage(site, tid, name, n));
  } catch (e) { listBox.innerHTML = '<div class="empty">加载失败：' + esc(e.message) + '</div>'; }
}

// 详情缓存：实测详情接口需 2~3.2s（站点返回 146KB/20 条），是链路最慢的一环。
// 用「悬停预取 + 缓存」把点击到出详情的等待降到接近 0。
const detailCache = new Map();   // siteKey|vodId -> {v, at}
const DETAIL_TTL = 10 * 60 * 1000;

async function fetchDetail(site, id, timeout, fresh) {
  const key = site.key + '|' + id;
  const hit = detailCache.get(key);
  // v1.23：追剧检查传 fresh=true 绕过 10min 内存缓存，避免读到旧集数
  if (!fresh && hit && Date.now() - hit.at < DETAIL_TTL) return hit.v;
  // v1.13.4：苹果CMS 详情参数是 ids，不是 id。
  // 实测用 id= 时站点会直接忽略该参数、返回首页最新 20~30 条 → 取 list[0] 拿到的是
  // 完全不相干的第一条（实测「极品仙侠学院」点进去显示「代考风暴」）。
  // 因此主用 ids，并对返回的 vod_id 做一致性校验；ids 不支持时再回退 id。
  const pick = (d, want) => {
    const L = Array.isArray(d && d.list) ? d.list : [];
    if (!L.length) return null;
    // 优先精确匹配请求的 id，匹配不到再退而取第一条（部分站 id 类型不一致）
    return L.find((v) => String(v.vod_id) === String(want)) || L[0];
  };
  const remember = (v) => {
    detailCache.set(key, { v, at: Date.now() });
    detailDiskPut(site, id, v);   // v1.17：落盘，供历史秒起播
  };
  try {
    const d = await cmsGet(join(apiBase(site), { ac: 'videolist', ids: id }), timeout || 8000);
    const v = pick(d, id);
    if (v) { remember(v); return v; }
  } catch (e) {}
  // 回退：个别站只认 id
  try {
    const d = await cmsGet(join(apiBase(site), { ac: 'videolist', id }), timeout || 8000);
    const v = pick(d, id);
    // 只有精确匹配 id 才算成功，否则说明站点忽略了参数，返回的是首页数据
    if (v && String(v.vod_id) === String(id)) { remember(v); return v; }
  } catch (e) {}
  return null;
}

// 悬停海报时后台预取详情（节流 220ms，避免划过时打爆接口）
let prefetchTimer = null;
function prefetchDetail(site, id) {
  clearTimeout(prefetchTimer);
  prefetchTimer = setTimeout(() => { fetchDetail(site, id); }, 220);
}

async function openDetail(site, id, fallbackName) {
  const c = $('#content');
  const cached = detailCache.get(site.key + '|' + id);
  if (cached && Date.now() - cached.at < DETAIL_TTL) {
    renderDetail(site, cached.v, fallbackName, id);
    return;
  }

  // v1.17：落盘缓存命中 → 先用旧详情秒渲染（历史再打开不用等网络），后台再拉新详情。
  const disk = detailDiskGet(site, id);
  const myToken = (openDetail._token = (openDetail._token || 0) + 1);
  if (disk) {
    detailCache.set(site.key + '|' + id, { v: disk, at: Date.now() });
    renderDetail(site, disk, fallbackName, id);
    // 后台静默刷新：有新详情且用户还在本页、未开始播放时无感重渲染
    fetchDetail(site, id).then((fresh) => {
      if (!fresh || myToken !== openDetail._token) return;
      if ($('#player') && !$('#player').classList.contains('hidden')) return;  // 已在播放，不打断
      if (!$('.detail') || !$('#content')) return;
      if (JSON.stringify(fresh.vod_play_url) === JSON.stringify(disk.vod_play_url)) return;  // 线路无变化
      renderDetail(site, fresh, fallbackName, id);
    }).catch(() => {});
    return;
  }

  c.innerHTML = '<div class="empty"><span class="spinner"></span>加载详情…</div>';
  const v = await fetchDetail(site, id);
  if (!v) {
    // v1.13.4：详情取不到（站点异常/不兼容 ids 参数）时明确提示，
    // 绝不再拿首页最新一条冒充 —— 否则会出现「点进去的片子跟海报对不上」。
    c.innerHTML = '<div class="crumb">‹ 返回列表</div><div class="empty">「' + esc(fallbackName || id) +
      '」的详情加载失败<br><span class="muted">该站点可能暂时异常，或不兼容详情接口，可换其它站点重试</span></div>';
    const cr = $('.crumb');
    if (cr) cr.onclick = () => { if (state.view === 'search') renderSearch(); else renderHome(); };
    return;
  }
  renderDetail(site, v, fallbackName, id);
}

function renderDetail(site, v, fallbackName, id) {
  const c = $('#content');
  const playFrom = String(v.vod_play_from || '').split('$$$').filter(Boolean);
  const playUrl = String(v.vod_play_url || '').split('$$$').filter(Boolean);
  const referer = siteReferer(site);
  const sources = (playUrl.length ? playUrl : ['']).map((blk, i) => ({
    name: playFrom[i] || ('线路' + (i + 1)),
    eps: blk.split('#').map((seg) => {
      const p = seg.indexOf('$');
      return p > 0 ? { name: seg.slice(0, p), url: seg.slice(p + 1) } : { name: '第' + (i + 1) + '集', url: seg };
    }).filter((e) => /^https?:\/\//i.test(e.url) || /\.m3u8?/i.test(e.url))
      .map((e) => { e.referer = referer; return e; }),
  }));
  const pic = v.vod_pic && /^https?:/i.test(v.vod_pic)
    ? ' style="background-image:url(' + esc(v.vod_pic) + ')"' : '';
  c.innerHTML = '<div class="crumb">‹ 返回列表</div><div class="detail">' +
    '<div class="cover"' + pic + '></div><div class="info">' +
    '<h2>' + esc(v.vod_name || fallbackName) + '</h2>' +
    '<div class="meta">分类：<b>' + esc(v.vod_class || '-') + '</b>　年份：' + esc(v.vod_year || '-') +
    '　主演：' + esc((v.vod_actor || '').slice(0, 80) || '-') + '<br>来源站：<b>' + esc(site.name) + '</b>　备注：' + esc(v.vod_remarks || '-') + '</div>' +
    '<div class="desc">' + esc((v.vod_content || '').replace(/<[^>]+>/g, '').slice(0, 300) || '暂无简介') + '</div>' +
    '<button class="playbtn" id="btnPlayFirst">▶ 立即播放</button>' +
    '<button class="ghost-btn follow-toggle" id="btnFollow">' + (followHas({ id, siteKey: site.key }) ? '★ 已追剧' : '＋ 追剧') + '</button>' +
    '<div id="srcTabs" class="src-tabs"></div><div id="epGrid" class="ep-grid"></div>' +
    '</div></div>';
  $('.crumb').onclick = () => { if (state.view === 'search') renderSearch(); else renderHome(); };
  const fb = $('#btnFollow');
  if (fb) fb.onclick = () => {
    const on = followToggle(v, site);
    fb.textContent = on ? '★ 已追剧' : '＋ 追剧';
    if (state.view === 'follow') renderFollow();
  };
  const srcTabs = $('#srcTabs'), epGrid = $('#epGrid');
  let cur = 0;
  function renderEps() {
    srcTabs.innerHTML = sources.map((s, i) => '<div class="src-tab' + (i === cur ? ' active' : '') + '" data-i="' + i + '">' + esc(s.name) + '</div>').join('');
    $$('.src-tab', srcTabs).forEach((el) => el.onclick = () => { cur = +el.dataset.i; renderEps(); });
    epGrid.innerHTML = (sources[cur] ? sources[cur].eps : []).map((e, i) =>
      '<div class="ep" data-i="' + i + '">' + esc(e.name) + '</div>').join('') || '<div class="muted">未解析到可播放地址</div>';
    $$('.ep', epGrid).forEach((el) => el.onclick = () => {
      $$('.ep', epGrid).forEach((x) => x.classList.remove('active'));
      el.classList.add('active');
      const ep = sources[cur].eps[+el.dataset.i];
      openPlayer(v.vod_name || fallbackName, [ep], 0, { site: site.name, id, srcName: sources[cur].name, allSources: sources, srcIdx: cur });
    });
  }
  renderEps();
  $('#btnPlayFirst').onclick = () => {
    const eps = sources[cur] ? sources[cur].eps : [];
    if (!eps.length) { toast('没有可播放地址'); return; }
    openPlayer(v.vod_name || fallbackName, eps, 0, { site: site.name, id, srcName: sources[cur].name, allSources: sources, srcIdx: cur });
  };
  addHistory({ name: v.vod_name || fallbackName, id, site: site.name, siteKey: site.key, pic: v.vod_pic, type: 'vod' });

  // v1.14：真·续播——从历史页进入时，按记忆的线路/集名定位，自动播放并跳到上次时间点。
  // 历史里只有集名（ep）与秒数（pos），线路名（src）为可选项；定位失败则回退第一集，不打扰用户。
  const resume = state.pendingResume;
  if (resume && resume.pos > 0) {
    state.pendingResume = null;
    let sIdx = 0, eIdx = 0;
    if (resume.src) {
      const hit = sources.findIndex((s) => s.name === resume.src);
      if (hit >= 0) sIdx = hit;
    }
    const eps = sources[sIdx] ? sources[sIdx].eps : [];
    if (resume.ep && eps.length) {
      const hit = eps.findIndex((e) => e.name === resume.ep);
      if (hit >= 0) eIdx = hit;
    }
    if (eps.length) {
      // 用 setTimeout 让详情 DOM 先稳定，再进播放器（避免 openPlayer 里 $$('.ep') 拿到旧节点）
      setTimeout(() => {
        openPlayer(v.vod_name || fallbackName, eps, eIdx, { site: site.name, id, resume, srcName: sources[sIdx].name, allSources: sources, srcIdx: sIdx });
        toast('接着上次看：' + fmtTime(resume.pos));
      }, 60);
    }
  }
}

// ---------- player ----------
// 交互要点（对齐影视仓习惯）：
//  · 单击画面 = 暂停/恢复；不再有常驻的中央播放按钮（仅暂停/恢复时短暂显示图标）
//  · 双击画面 = 全屏
//  · 独立按钮：全屏 / 小窗(画中画) / 弹幕开关 / 系统播放器
// ---- v1.16：跳过片头 / 片尾自动下一集 -----------------------------------
// ---- v1.20：每部剧独立的片头 / 片尾跳过设置 --------------------------------
// 诉求：不同片子片头片尾长度差很多（网剧 90s、老片 5s、短剧几乎没有），
// 全局一个数不现实 → 按「剧名」单独存一份覆盖值，播放中随时可改、立即生效。
// 优先级：单片覆盖 > 全局设置 > 内置默认。null 表示"该项不覆盖，沿用全局"。
const SKIP_PROFILE_KEY = 'ms_skip_profiles';
function getSkipProfiles() { return loadLS(SKIP_PROFILE_KEY, {}) || {}; }
function currentSkipTitle() {
  const cp = state.currentPlay;
  return cp && cp.title ? String(cp.title) : '';
}
function getSkipProfile(title) {
  const m = getSkipProfiles();
  return m[String(title || '')] || null;
}
function setSkipProfile(title, patch) {
  const t = String(title || '');
  if (!t) return;
  const m = getSkipProfiles();
  const cur = m[t] || {};
  m[t] = {
    intro: patch && patch.intro !== undefined ? patch.intro : (cur.intro !== undefined ? cur.intro : null),
    outro: patch && patch.outro !== undefined ? patch.outro : (cur.outro !== undefined ? cur.outro : null),
    auto: patch && patch.auto !== undefined ? patch.auto : (cur.auto !== undefined ? cur.auto : null),
  };
  saveLS(SKIP_PROFILE_KEY, m);
}
function clearSkipProfile(title) {
  const m = getSkipProfiles();
  delete m[String(title || '')];
  saveLS(SKIP_PROFILE_KEY, m);
}

// 设置项：skipIntro（片头秒数，0=关闭，默认 90）、skipOutro（片尾秒数，0=关闭，默认 120）
// 只影响点播；历史进度写入仍记录真实时间点，续播时按用户设置重新判定。
function getSkipSettings() {
  const s = state.settings || {};
  const prof = getSkipProfile(currentSkipTitle());
  const introRaw = prof && prof.intro != null ? prof.intro : (s.skipIntro != null ? s.skipIntro : 90);
  const outroRaw = prof && prof.outro != null ? prof.outro : (s.skipOutro != null ? s.skipOutro : 120);
  const intro = Math.max(0, Number(introRaw) || 0);
  const outro = Math.max(0, Number(outroRaw) || 0);
  const auto = prof && prof.auto != null ? !!prof.auto : (s.skipOutroAuto !== false);
  return { intro, outro, auto };
}
// v1.19：片尾自适应。固定 120s 对 3~10 分钟的短剧太长，会提前一整段切走。
// 规则：取「用户设置的秒数」「时长的 8%（至少 15s）」「时长的 30%」三者最小值。
//  - 45 分钟长剧：min(120, 216, 810) = 120，保持原行为；
//  - 10 分钟：min(120, 48, 180) = 48s；
//  - 3 分钟短剧：min(120, 15, 54) = 15s，不再一口气跳掉 2/3 集。
// 用户在设置里关掉「片尾自适应」(skipOutroAuto=false) 时回退到固定值。
function effectiveOutro(duration) {
  const { outro, auto } = getSkipSettings();
  if (!outro || !isFinite(duration) || duration <= 0) return outro;
  if (!auto) return outro;
  const byRatio = Math.max(15, Math.floor(duration * 0.08));
  const byCap = Math.floor(duration * 0.3);
  return Math.max(0, Math.min(outro, byRatio, byCap));
}
function resetSkipState() {
  state.skipIntroShown = false;   // 当前集是否已显示过"跳过片头"按钮
  state.outroFired = false;       // 当前集是否已触发过片尾下一集
  const b = $('#btnSkipIntro');
  if (b) b.classList.add('hidden');
}
function applySkipIntro() {
  const v = artVideo();
  const { intro } = getSkipSettings();
  if (!v || !intro) return;
  try { v.currentTime = intro; } catch (e) {}
  if (state.currentPlay) state.currentPlay.lastPos = intro;
  const b = $('#btnSkipIntro');
  if (b) b.classList.add('hidden');
  state.skipIntroShown = true;
  toast('已跳过片头 ' + intro + ' 秒');
}
// 在 timeupdate 里调用：控制"跳过片头"按钮显隐 + 片尾自动下一集
function handleSkipOnTimeUpdate(v) {
  const { intro } = getSkipSettings();
  const cur = v.currentTime || 0;
  const dur = v.duration || 0;
  const outro = effectiveOutro(dur);   // v1.19：短剧不再固定跳 120 秒
  // 片头：开局 intro 秒内显示跳过按钮（只显示一次窗口期）
  const skipBtn = $('#btnSkipIntro');
  if (skipBtn) {
    if (intro > 0 && cur < intro && dur > intro) skipBtn.classList.remove('hidden');
    else skipBtn.classList.add('hidden');
  }
  // 片尾：剩余时间 <= outro 且未触发过 → 自动下一集
  if (outro > 0 && dur > 0 && !state.outroFired && dur - cur <= outro && cur > dur * 0.4) {
    state.outroFired = true;
    const cp = state.currentPlay;
    if (cp && cp.episodes && cp.idx < cp.episodes.length - 1) {
      toast('片尾，自动播放下一集');
      switchEpisode(cp.idx + 1);
    }
  }
}

// v1.20：跳过设置面板 —— 按「当前这一部」设定，播放中随时可改、立即生效。
function updateSkipCfgButton() {
  const b = $('#btnSkipCfg');
  if (!b) return;
  const eff = getSkipSettings();
  const prof = getSkipProfile(currentSkipTitle());
  b.textContent = (prof ? '✎' : '') + '⏱';
  b.title = (prof ? '本片已单独设定' : '跳过设置（当前沿用全局）')
    + '：片头 ' + eff.intro + 's / 片尾 ' + eff.outro + 's' + (eff.auto ? '（自适应开）' : '');
}
function openSkipCfg() {
  const cp = state.currentPlay;
  if (!cp || !cp.title) { toast('请先播放一部剧，再设置跳过时间'); return; }
  const eff = getSkipSettings();
  const t = $('#skipCfgTitle');
  if (t) t.textContent = cp.title + (cp.epName ? ' · ' + cp.epName : '');
  const i1 = $('#skipCfgIntro'), i2 = $('#skipCfgOutro'), a = $('#skipCfgAuto');
  if (i1) i1.value = eff.intro;
  if (i2) i2.value = eff.outro;
  if (a) a.checked = eff.auto !== false;
  const d = $('#skipCfgDialog');
  if (d) d.classList.remove('hidden');
}
function applySkipCfg() {
  const title = currentSkipTitle();
  if (!title) return;
  const intro = Math.min(600, Math.max(0, parseInt($('#skipCfgIntro').value, 10) || 0));
  const outro = Math.min(600, Math.max(0, parseInt($('#skipCfgOutro').value, 10) || 0));
  const auto = !!$('#skipCfgAuto').checked;
  setSkipProfile(title, { intro: intro, outro: outro, auto: auto });
  const d = $('#skipCfgDialog');
  if (d) d.classList.add('hidden');
  resetSkipState();          // 片头按钮按新值重新判定
  updateSkipCfgButton();
  toast('已按本片设定：片头 ' + intro + ' 秒 / 片尾 ' + outro + ' 秒');
}
function resetSkipCfg() {
  clearSkipProfile(currentSkipTitle());
  const d = $('#skipCfgDialog');
  if (d) d.classList.add('hidden');
  resetSkipState();
  updateSkipCfgButton();
  toast('已恢复全局跳过设置');
}

// v1.16：切换集——episodeList 点击、上一集/下一集按钮、片尾自动播下一集都走这里
function switchEpisode(i) {
  const cp = state.currentPlay;
  if (!cp || !cp.episodes) return false;
  const eps = cp.episodes;
  if (i < 0 || i >= eps.length) return false;
  const old = cp.idx;
  cp.idx = i;
  cp.epIdx = i;
  cp.epName = eps[i] ? eps[i].name : '';
  cp.lastPos = 0;                       // 切集清零，不把上一集进度带过去
  cp.resume = null;                     // 消费掉续播位点
  cp.triedSrc = new Set();
  if (cp.srcIdx != null) cp.triedSrc.add(cp.srcIdx);
  // 高亮选集
  const list = $('#episodeList');
  if (list) {
    $$('.ep', list).forEach((x) => x.classList.toggle('active', +x.dataset.i === i));
    const act = list.querySelector('.ep.active');
    if (act && act.scrollIntoView) { try { act.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
  }
  const title = cp.title;
  $('#playerTitle').textContent = title + (eps.length > 1 ? ' · ' + (eps[i] ? eps[i].name : '') : '');
  updateEpButtons();
  // 片头跳过状态复位
  resetSkipState();
  playEpisode(eps[i], title);
  return true;
}

function updateEpButtons() {
  const cp = state.currentPlay;
  const prev = $('#btnPrevEp'), next = $('#btnNextEp');
  if (prev) prev.disabled = !cp || !cp.episodes || cp.idx <= 0;
  if (next) next.disabled = !cp || !cp.episodes || cp.idx >= cp.episodes.length - 1;
}

function openPlayer(title, episodes, idx, meta) {
  state.currentPlay = { title, episodes, idx };
  // v1.14：点播自动换线所需上下文——全部线路 + 当前线路下标 + 当前集信息。
  // allSources 形如 [{name, eps:[{name,url}]}]，由 renderDetail 传入；
  // 没有时（老调用/测试桩）保持 null，vodAutoNextLine 会安全返回 false。
  if (meta && Array.isArray(meta.allSources)) {
    state.currentPlay.allSources = meta.allSources;
    state.currentPlay.srcIdx = meta.srcIdx || 0;
    state.currentPlay.triedSrc = new Set();
  }
  $('#player').classList.remove('hidden');
  $('#playerTitle').textContent = title + (episodes.length > 1 ? ' · ' + (episodes[idx] ? episodes[idx].name : '') : '');
  const list = $('#episodeList');
  list.innerHTML = episodes.map((e, i) => '<div class="ep' + (i === idx ? ' active' : '') + '" data-i="' + i + '">' + esc(e.name) + '</div>').join('');
  $('#episodeCount').textContent = '(' + episodes.length + ')';
  $$('.ep', list).forEach((el) => el.onclick = () => switchEpisode(+el.dataset.i));
  // v1.16：右下角上下集按钮
  const bp = $('#btnPrevEp'), bn = $('#btnNextEp');
  if (bp) bp.onclick = () => switchEpisode(state.currentPlay.idx - 1);
  if (bn) bn.onclick = () => switchEpisode(state.currentPlay.idx + 1);
  const bskip = $('#btnSkipIntro');
  if (bskip) bskip.onclick = applySkipIntro;
  updateEpButtons();
  $('#btnExternal').onclick = () => {
    const ep = episodes[state.currentPlay ? state.currentPlay.idx : idx];
    if (!ep) return;
    MS.openWithPlayer(ep.url, title + '_' + ep.name).then((r) => toast(r && r.error ? '调用失败' : '已用系统播放器打开'));
  };
  syncDanmakuButton();
  // v1.14：续播位点随 meta 传入（只在从历史进入时有值），播完自动消费
  const resume = meta && meta.resume;
  state.currentPlay.resume = resume || null;
  if (meta && meta.srcName) state.currentPlay.srcName = meta.srcName;
  state.currentPlay.epIdx = idx;
  state.currentPlay.epName = episodes[idx] ? episodes[idx].name : '';
  state.currentPlay.lastPos = 0;
  resetSkipState();
  updateSkipCfgButton();   // v1.20：切到新片时刷新「跳过设置」按钮状态
  playEpisode(episodes[idx], title);
}

function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return (h ? h + ':' : '') + mm + ':' + String(s).padStart(2, '0');
}

// 判断一个直播地址是否为 FLV（内置 hls.js 无法解码，必须走外部播放器）。
// 覆盖 .flv 后缀、?format=flv 之类参数、以及 /flv/ 路径段。
function isFlvUrl(url) {
  const s = String(url || '').toLowerCase();
  return /\.flv(\?|$)/.test(s) || /[?&](?:format|type|ext)=flv\b/.test(s) || /\/flv(?:\/|\?|$)/.test(s);
}

// 本机可用的外部硬解播放器（按轻快优先排序），用于 FLV 自动接管
function availableExternalPlayer() {
  return ['mpv', 'vlc', 'potplayer'].find((k) => liveState.players && liveState.players[k]) || null;
}
// v1.11：直播选播放器——用户设定有效就用它，否则回退到本机可用播放器。
// 旧存档里的 'builtin' 现在一律视为无效（内置播放器已从直播链路移除）。
function pickLivePlayer() {
  const chosen = liveState.player;
  if (chosen && chosen !== 'builtin' && liveState.players && liveState.players[chosen]) return chosen;
  return availableExternalPlayer();
}

// 统一的 hls.js「流畅优先」基础配置。IPTV / 采集站源多为普通 HLS（非 LL-HLS），
// 低延迟模式只会把缓冲压到很小、网络一抖就反复卡顿；这里宁可多缓冲几秒换稳定播放。
// extra 用于叠加线路特有项（如直播的本地代理 xhrSetup）。
function hlsFastConfig(extra) {
  const base = {
    enableWorker: true,        // 解封装放 Worker，软解时尤其不能关（否则全压主线程）
    lowLatencyMode: false,     // 关低延迟：换取更大缓冲、抗抖动
    capLevelToPlayerSize: true,// 按播放器尺寸限码率，小窗不硬解高码率
    maxBufferLength: 24,       // 目标缓冲 24s（原 12s 太短）
    maxMaxBufferLength: 60,    // 上限 60s（原 30s）
    backBufferLength: 30,      // 回看缓冲 30s
    fragLoadingMaxRetry: 3,
    levelLoadingMaxRetry: 3,
    manifestLoadingMaxRetry: 2,
  };
  return Object.assign(base, extra || {});
}

// v1.13：ArtPlayer 内部 <video> 的取用入口。弹幕/进度/控制都挂在这个元素上，
// 这样换播放器时业务代码不必散落改动。
function artVideo() { return state.art && state.art.video ? state.art.video : null; }

// ---- v1.19：音量 / 静音 / 倍速记忆 ----------------------------------------
// ArtPlayer 自带设置菜单能调音量与倍速，但它不跨「播放实例 + 应用重启」稳定记住。
// 这里在 <video> 层统一记录：用户经 ArtPlayer 控制栏或旧控制条调整都会触发
// volumechange / ratechange，节流后落本地；新建播放器时先恢复再交给用户。
const PLAY_PREFS_KEY = 'ms_play_prefs';
function getPlayPrefs() {
  const d = loadLS(PLAY_PREFS_KEY, {}) || {};
  let volume = Number(d.volume);
  if (!isFinite(volume) || volume < 0 || volume > 1) volume = 1;
  let rate = Number(d.rate);
  if (!isFinite(rate) || rate < 0.25 || rate > 4) rate = 1;
  return { volume: volume, muted: !!d.muted, rate: rate };
}
function savePlayPrefs(patch) {
  const cur = getPlayPrefs();
  saveLS(PLAY_PREFS_KEY, Object.assign(cur, patch || {}));
}
function applyPlayPrefs(v) {
  if (!v) return;
  const p = getPlayPrefs();
  try { v.volume = p.volume; } catch (e) {}
  try { v.muted = p.muted; } catch (e) {}
  try { v.playbackRate = p.rate; } catch (e) {}
}
// 绑定记忆监听。用 trailing 节流：连续拖动音量条时合并成一次写，
// 最后一次调整也不会丢。返回解绑函数，切实例时若需要可主动清理。
function bindPlayPrefsRecorder(v) {
  if (!v) return () => {};
  let timer = null;
  const rec = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      savePlayPrefs({ volume: v.volume, muted: v.muted, rate: v.playbackRate });
    }, 250);
  };
  v.addEventListener('volumechange', rec);
  v.addEventListener('ratechange', rec);
  return () => { if (timer) { clearTimeout(timer); timer = null; } };
}

// ---- v1.19：缓冲状态提示 --------------------------------------------------
// 采集站 HLS 经常「能初始化但拉不动分片」，原先只有一个静态文案，用户分不清
// 是卡住还是没开始播。这里在等待数据 300ms 后显示 spinner，恢复播放立即消失。
// 延迟显示是为了过滤切集/seek 时那一两帧的正常 buffering，避免疯狂闪烁。
function showBuffering(on) {
  const el = $('#playerBuffering');
  if (!el) return;
  if (on) el.classList.remove('hidden');
  else el.classList.add('hidden');
}
function bindBufferingHint(v, artInst) {
  if (!v) return;
  let timer = null;
  const show = () => {
    if (state.art !== artInst || timer) return;
    timer = setTimeout(() => {
      timer = null;
      if (state.art === artInst) showBuffering(true);
    }, 300);
  };
  const hide = () => {
    if (timer) { clearTimeout(timer); timer = null; }
    showBuffering(false);
  };
  v.addEventListener('waiting', show);
  v.addEventListener('stalled', show);
  v.addEventListener('playing', hide);
  v.addEventListener('canplay', hide);
  v.addEventListener('seeked', hide);
}

// v1.18：给 ArtPlayer 设置面板注册 HLS 画质选择器。
// 参考 ArtPlayer 官方 artplayer-plugin-hls-control 的 selector 结构，但这里只做最小实现，
// 不额外引入插件文件；档位来自实际 hls.levels，用户可随时切回「自动」交给 ABR。
function installHlsQualitySetting(art, hls) {
  if (!art || !art.setting || typeof art.setting.update !== 'function') return;
  if (!hls || !hls.levels || hls.levels.length < 2) return;
  const seen = new Set();
  // 按实际码率/分辨率降序，不按 manifest 里的下标（采集站档位顺序经常是乱的）。
  const ranked = hls.levels.map((lv, i) => ({ lv, i })).sort((a, b) => {
    const sa = (a.lv.bitrate || 0) + (a.lv.height || 0) * 1e6;
    const sb = (b.lv.bitrate || 0) + (b.lv.height || 0) * 1e6;
    return sb - sa;
  });
  const selector = [];
  ranked.forEach(({ lv, i }) => {
    const h = lv.height || Math.round((lv.bitrate || 0) / 1e6);
    const html = h ? h + 'P' : ('档位' + (i + 1));
    if (seen.has(html)) return;
    seen.add(html);
    selector.push({ html: html, value: i, default: hls.currentLevel === i });
  });
  selector.push({ html: '自动', value: -1, default: hls.currentLevel === -1 });
  const onSelect = (item) => {
    try { hls.currentLevel = item.value; } catch (e) {}
    if (art.notice) art.notice.show = '画质: ' + item.html;
    return item.html;
  };
  const doUpdate = () => {
    try {
      const lv = hls.levels[hls.currentLevel];
      art.setting.update({
        name: 'ms-quality',
        html: '画质',
        tooltip: hls.currentLevel === -1 || !lv ? '自动' : (lv.height ? lv.height + 'P' : '自动'),
        width: 180,
        selector: selector,
        onSelect: onSelect,
      });
    } catch (e) {
      if (!art._msQualityRetried) { art._msQualityRetried = true; setTimeout(doUpdate, 300); }
    }
  };
  doUpdate();
}

// v1.13 / v1.18：makeM3u8Loader —— ArtPlayer customType 回调 (video, url, art)。
// v1.18 调整：不再 MANIFEST_PARSED 强制最高码率（弱网易卡），改为：
//  1. abrEwmaDefaultEstimate=4e6 只作为起播估计，后续交给 hls.js ABR 自动升降档；
//  2. 保留大缓冲（24/60s）+ 低延迟关闭，抗采集站抖动；
//  3. MANIFEST_PARSED 时给设置面板注册「画质」选择器（自动/各档）；
//  4. fatal 错误分级恢复（startLoad / recoverMediaError），最多 2 次，再失败换线；
//  5. xhrSetup 注入 Referer（v1.18 修通生产者），应对采集站防盗链。
function makeM3u8Loader(video, url, art) {
  const msg = $('#playerMsg');
  const cfg = hlsFastConfig({
    abrEwmaDefaultEstimate: 4e6,
    startLevel: -1,
  });
  if (state.currentPlay && state.currentPlay.referer) {
    const ref = state.currentPlay.referer;
    cfg.xhrSetup = (xhr) => { try { xhr.setRequestHeader('Referer', ref); } catch (e) {} };
  }
  let hls;
  try { hls = new window.Hls(cfg); }
  catch (e) {
    if (msg) { msg.textContent = 'HLS 初始化失败：' + (e && e.message || e); msg.classList.remove('hidden'); }
    return;
  }
  let recovered = 0;
  hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
    installHlsQualitySetting(art, hls);
  });
  hls.on(window.Hls.Events.ERROR, (_e, data) => {
    if (!data || !data.fatal) return;
    if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR && recovered < 2) {
      recovered++; hls.startLoad(); return;
    }
    if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && recovered < 2) {
      recovered++; hls.recoverMediaError(); return;
    }
    // v1.14：本地恢复 2 次仍失败 → 尝试其它线路的同一集；无其它线路才提示错误
    if (!vodAutoNextLine()) {
      if (msg) {
        msg.textContent = '播放出错（' + data.type + '）。可点右上角「系统播放器」重试。';
        msg.classList.remove('hidden');
      }
    }
  });
  hls.loadSource(url);
  hls.attachMedia(video);
  state.artHls = hls;
  if (art && art.once) {
    art.once('destroy', () => {
      try { hls.destroy(); } catch (e) {}
      if (state.artHls === hls) state.artHls = null;
    });
  }
}

// v1.18：点播 FLV 走 mpegts.js（MSE），不塞给原生 <video>。
// mpegts.js 只在遇到 FLV 时懒加载，首屏体积不受影响；失败先换线，没线可换再交给系统播放器。
function makeFlvLoader(video, url, art) {
  const msg = $('#playerMsg');
  const M = window.mpegts;
  const cp = state.currentPlay;
  const title = cp && cp.title ? cp.title : '视频';
  if (!M || !M.createPlayer) {
    fallbackToExternalPlayer(url, title, 'FLV 播放组件未加载');
    return;
  }
  let player;
  try {
    player = M.createPlayer({ type: 'flv', url, isLive: false, lazyLoad: false, enableWorker: false });
    player.attachMediaElement(video);
    player.load();
    const p = player.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch (e) {
    fallbackToExternalPlayer(url, title, 'FLV 初始化失败');
    return;
  }
  state.artFlv = player;
  if (M.Events && M.Events.ERROR) {
    player.on(M.Events.ERROR, () => {
      if (state.artFlv !== player) return;
      try { player.pause(); } catch (e) {}
      if (!vodAutoNextLine()) fallbackToExternalPlayer(url, title, 'FLV 播放失败');
    });
  }
  if (art && art.once) {
    art.once('destroy', () => {
      try { player.destroy(); } catch (e) {}
      if (state.artFlv === player) state.artFlv = null;
    });
  }
}

// v1.18：内置播放器都搞不定时的兜底——调用本机 mpv/VLC/PotPlayer。
function fallbackToExternalPlayer(url, title, why) {
  const cp = state.currentPlay;
  const name = (cp && cp.epName) ? ('_' + cp.epName) : '';
  const msg = $('#playerMsg');
  if (msg) {
    msg.textContent = (why || '当前格式内置播放器不支持') + '，正在用系统播放器打开…';
    msg.classList.remove('hidden');
  }
  if (!MS || !MS.openWithPlayer) return;
  MS.openWithPlayer(url, String(title || '视频') + name).then((r) => {
    if (msg) msg.textContent = (r && r.error) ? ('系统播放器打开失败：' + r.error) : '已用系统播放器打开';
  }).catch(() => {
    if (msg) msg.textContent = '系统播放器打开失败';
  });
}

// 销毁当前 ArtPlayer 实例（切集/切源/关播放器都走这里）
function destroyArt() {
  if (state._prefsUnbind) { try { state._prefsUnbind(); } catch (e) {} state._prefsUnbind = null; }
  showBuffering(false);   // v1.19：销毁播放器时不能留下"缓冲中"遮罩
  if (state.artHls) { try { state.artHls.destroy(); } catch (e) {} state.artHls = null; }
  if (state.artFlv) { try { state.artFlv.destroy(); } catch (e) {} state.artFlv = null; }
  if (state.art) { try { state.art.destroy(false); } catch (e) {} state.art = null; }
  if (state.playerHls) { try { state.playerHls.destroy(); } catch (e) {} state.playerHls = null; }
}

// v1.18：线路粒度健康缓存（与 v1.17 站点级 BENCH 分开，粒度不同）。
// 成功 30min、失败 10min；只按「片名 + 线路名」记，换集仍复用同一条线路的判断。
const VOD_LINE_TTL_OK = 30 * 60 * 1000;
const VOD_LINE_TTL_BAD = 10 * 60 * 1000;
function vodLineKey(title, srcName) { return String(title || '') + '|' + String(srcName || ''); }
function vodLineHealth() { return loadLS('ms_vod_line_health', {}); }
function vodLineMark(title, srcName, ok) {
  const key = vodLineKey(title, srcName);
  if (!key || key === '|') return;
  const map = vodLineHealth();
  map[key] = { ok: !!ok, at: Date.now() };
  saveLS('ms_vod_line_health', map);
}
function vodLineScore(title, srcName) {
  const rec = vodLineHealth()[vodLineKey(title, srcName)];
  if (!rec || !rec.at) return 0;
  const ttl = rec.ok ? VOD_LINE_TTL_OK : VOD_LINE_TTL_BAD;
  if (Date.now() - rec.at > ttl) return 0;
  return rec.ok ? 1 : -1;
}

// v1.14 / v1.18：点播失效自动换线 —— 当前线路播放失败时，切到其它线路的「同一集」重试。
// v1.18：先按线路健康度排序（健康 > 未知 > 曾失败），不再无脑从线路1顺序试。
// 返回 true 表示已发起换线（调用方不要再显示错误提示）；false 表示没有其它线路可试。
function vodAutoNextLine() {
  const cp = state.currentPlay;
  if (!cp || !Array.isArray(cp.allSources) || cp.allSources.length < 2) return false;
  const tried = cp.triedSrc || (cp.triedSrc = new Set());
  const badIdx = cp.srcIdx || 0;
  tried.add(badIdx);
  const badSrc = cp.allSources[badIdx] || {};
  vodLineMark(cp.title, badSrc.name || badSrc, false);
  const epName = cp.epName;
  const order = cp.allSources.map((s, i) => i).filter((i) => !tried.has(i));
  order.sort((a, b) => {
    const sa = vodLineScore(cp.title, cp.allSources[a].name);
    const sb = vodLineScore(cp.title, cp.allSources[b].name);
    return sb - sa;
  });
  if (!order.length) return false;
  const next = order[0];
  const src = cp.allSources[next];
  // 按集名匹配同一集，匹配不到就用对应下标的集，再不行用第一集
  let ep = null;
  if (epName && src.eps) ep = src.eps.find((e) => e.name === epName);
  if (!ep && src.eps && cp.epIdx != null) ep = src.eps[Math.min(cp.epIdx, src.eps.length - 1)];
  if (!ep && src.eps) ep = src.eps[0];
  if (!ep || !ep.url) return false;
  cp.srcIdx = next;
  cp.srcName = src.name || ('线路' + (next + 1));
  const msg = $('#playerMsg');
  if (msg) { msg.textContent = '线路播放失败，自动切到「' + cp.srcName + '」…'; msg.classList.remove('hidden'); }
  // 换线后保留续播位点（从失败处接着试），但不再重复提示
  const resume = cp.resume ? cp.resume : null;
  const prevPos = cp.lastPos;
  if (prevPos > 0) cp.resume = { pos: prevPos, ep: epName };
  // 用完整线路重新开播：更新标题里的线路名、episode 列表指向新线路
  cp.episodes = src.eps;
  cp.idx = src.eps.indexOf(ep);
  if (cp.idx < 0) cp.idx = 0;
  // 同步集名/集号：否则连续换线时 epName 还是旧的，下一跳又按错集匹配
  cp.epIdx = cp.idx;
  cp.epName = ep.name;
  const title = cp.title;
  const list = $('#episodeList');
  if (list) {
    list.innerHTML = src.eps.map((e, i) => '<div class="ep' + (i === cp.idx ? ' active' : '') + '" data-i="' + i + '">' + esc(e.name) + '</div>').join('');
    $$('.ep', list).forEach((el) => el.onclick = () => {
      $$('.ep', list).forEach((x) => x.classList.remove('active'));
      el.classList.add('active');
      cp.idx = +el.dataset.i;
      $('#playerTitle').textContent = title + ' · ' + (src.eps[cp.idx] ? src.eps[cp.idx].name : '');
      playEpisode(src.eps[cp.idx], title);
    });
  }
  $('#playerTitle').textContent = title + ' · ' + src.name + ' · ' + ep.name;
  playEpisode(ep, title);
  return true;
}

function playEpisode(ep, title) {
  if (!ep || !ep.url) return;
  const url = ep.url;
  // 记录当前源/集信息——业务状态不依赖播放器 UI 库是否加载完成
  state.currentPlay = state.currentPlay || {};
  state.currentPlay.source = url;
  state.currentPlay.title = title;
  state.currentPlay.referer = ep.referer || '';
  const isFlv = isFlvUrl(url);
  // v1.16：播放器库改为异步加载。若尚未就绪，等待加载完成后重试一次。
  // v1.18：FLV 不依赖 hls.js，只有非 FLV 才要求 Hls 就绪。
  // 用 _playPending 标记防止重复触发（切集/换线可能并发调用）。
  if (!window.Artplayer || (!isFlv && !window.Hls)) {
    const ensure = window.__ensurePlayerLibs;
    if (ensure && !state._playPending) {
      state._playPending = true;
      const msg0 = $('#playerMsg');
      if (msg0) { msg0.textContent = '播放器组件加载中…'; msg0.classList.remove('hidden'); }
      ensure().then((ok) => {
        state._playPending = false;
        if (window.Artplayer && (isFlv || window.Hls)) playEpisode(ep, title);
        else if (msg0) {
          msg0.textContent = ok ? '播放器组件初始化失败，请重启应用' : '播放器组件加载失败，请检查 vendor 目录';
          msg0.classList.remove('hidden');
        }
      });
    }
    return;
  }
  // v1.18：mpegts.js 只在 FLV 时加载，避免拖慢首屏（v1.16 刚做过 idle 优化）。
  if (isFlv && !window.mpegts) {
    const ensureFlv = window.__ensureFlvLibs;
    if (ensureFlv && !state._flvPending) {
      state._flvPending = true;
      const msg1 = $('#playerMsg');
      if (msg1) { msg1.textContent = 'FLV 播放组件加载中…'; msg1.classList.remove('hidden'); }
      ensureFlv().then((ok) => {
        state._flvPending = false;
        if (window.mpegts) playEpisode(ep, title);
        else fallbackToExternalPlayer(url, title, 'FLV 组件加载失败');
      });
    }
    return;
  }
  const msg = $('#playerMsg');
  msg.classList.add('hidden');
  destroyArt();
  danmakuStop();
  const isHls = /\.m3u8?(\?|$)/i.test(url);
  if (!isHls && !/^https?:\/\//i.test(url)) {
    msg.textContent = '无法识别的播放地址：' + url.slice(0, 80);
    msg.classList.remove('hidden');
    return;
  }
  if (!window.Artplayer) {
    msg.textContent = '播放器组件未加载（artplayer.min.js 缺失？）';
    msg.classList.remove('hidden');
    return;
  }
  // TVBox 踩坑复刻：type/poster 只在有值时传，undefined 会触发 ArtPlayer option 校验器抛错 → 白屏。
  const opts = {
    container: $('#artContainer'),
    url: url,
    autoplay: true,
    // 用 ArtPlayer 默认全套控制栏（播放/进度/时间/音量/网页全屏/全屏 + 设置菜单倍速/比例/翻转）
    setting: true,
    hotkey: true,
    fastForward: true,
    lang: 'zh-cn',
    // ArtPlayer schema 要求 html（string|Element）必填；只给 name 会抛 "html require string or Element"
    contextmenu: [
      { html: '打开系统播放器', click: () => {
          MS.openWithPlayer(url, title).then((r) => toast(r && r.error ? '调用失败' : '已用系统播放器打开'));
        } },
    ],
  };
  if (isFlv) {
    opts.type = 'flv';
    opts.customType = { flv: makeFlvLoader };
  } else if (isHls) {
    opts.type = 'm3u8';
    opts.customType = { m3u8: makeM3u8Loader };
  }
  try {
    state.art = new window.Artplayer(opts);
  } catch (e) {
    msg.textContent = '播放器初始化失败：' + (e && e.message || e);
    msg.classList.remove('hidden');
    if (isFlv) fallbackToExternalPlayer(url, title, '播放器初始化失败');
    return;
  }
  const artInst = state.art;
  // v1.14：真·续播——播放器就绪后一次性跳到上次时间点。
  // 用 ArtPlayer 的 ready 事件；若播放器已就绪则直接 seek。seek 后清空位点，
  // 避免切集/换线时又把旧进度套到新片上。
  const resume = state.currentPlay && state.currentPlay.resume;
  if (resume && resume.pos > 0) {
    state.currentPlay.resume = null;
    let tries = 0;
    const doSeek = () => {
      const v = artVideo();
      // HLS 要等 manifest + 首片解析完才有 duration，固定延时不可靠 → 轮询到拿到为止（最多 3s）
      if (!v || !isFinite(v.duration) || v.duration <= 0) {
        if (++tries < 12) setTimeout(doSeek, 250);
        return false;
      }
      const target = Math.min(resume.pos, Math.max(0, v.duration - 2));
      try { v.currentTime = target; return true; } catch (e) { return false; }
    };
    setTimeout(doSeek, 120);
  }
  // ArtPlayer 自带控制栏，绑定一次业务事件（进度写历史 / 弹幕按钮状态）
  const video = artVideo();
  // v1.19：恢复上次音量/静音/倍速，再挂记忆监听（先恢复后绑定，避免把恢复值当用户操作重复写）。
  applyPlayPrefs(video);
  state._prefsUnbind = bindPlayPrefsRecorder(video);
  bindBufferingHint(video, artInst);
  showBuffering(false);   // 切集/换线时清掉上一集残留的缓冲遮罩
  // v1.18：稳定播放 2.5s 才把该线路记为健康，避免“能初始化但马上失败”被误记成功。
  if (video) {
    let markedHealthy = false;
    video.addEventListener('playing', () => {
      if (markedHealthy) return;
      markedHealthy = true;
      setTimeout(() => {
        if (state.art !== artInst) return;
        const cp = state.currentPlay;
        if (cp) vodLineMark(cp.title, cp.srcName || ((cp.allSources || [])[cp.srcIdx || 0] || {}).name, true);
      }, 2500);
    });
  }
  if (video) video.addEventListener('timeupdate', () => {
    // v1.16：跳过片头按钮显隐 + 片尾自动下一集
    handleSkipOnTimeUpdate(video);
    const now = Date.now();
    if (now - (video._lastProg || 0) > 5000) {
      video._lastProg = now;
      const epName = state.currentPlay && state.currentPlay.episodes && state.currentPlay.idx != null
        ? (state.currentPlay.episodes[state.currentPlay.idx] || {}).name : '';
      if (state.currentPlay) state.currentPlay.lastPos = video.currentTime;
      updateHistoryProgress(state.currentPlay && state.currentPlay.title, video.currentTime, epName);
    }
  });
  // v1.14 / v1.18：非 HLS 直链加载失败时也自动换线；HLS 走 makeM3u8Loader，FLV 走 makeFlvLoader。
  // data.error 只触发一次即换线，避免同一条线路反复 error 形成循环。
  if (video && !isHls && !isFlv) video.addEventListener('error', () => {
    if (video._vodSwitching) return;
    video._vodSwitching = true;
    if (!vodAutoNextLine()) {
      if (msg) {
        msg.textContent = '播放地址加载失败。可点右上角「系统播放器」重试，或到详情页换一条线路。';
        msg.classList.remove('hidden');
      }
    }
  });
}

// ---- 播放 / 暂停 ----
// v1.13：单击/双击画面交回 ArtPlayer 自己处理（单击暂停、双击全屏），
// 这里只保留顶栏按钮入口，避免重复绑定导致 toggle 两次等于没按。
function togglePlay() {
  if (state.art && typeof state.art.toggle === 'function') { state.art.toggle(); return; }
  const v = artVideo();
  if (!v) return;
  if (v.paused) v.play().catch(() => {}); else v.pause();
}
function showPlayIcon(paused) { /* v1.13：ArtPlayer 自带播放状态图标，保留函数名兼容旧调用 */ }

// ---- 全屏 / 小窗 ----
function toggleFullscreen() {
  const stage = $('#playerStage');
  if (!stage) return;
  try {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (stage.requestFullscreen) stage.requestFullscreen();
    else toast('当前环境不支持全屏');
  } catch (e) { toast('全屏切换失败：' + (e && e.message || e)); }
}
async function togglePiP() {
  const v = artVideo();
  if (!v) return;
  try {
    if (document.pictureInPictureElement) { await document.exitPictureInPicture(); return; }
    if (!document.pictureInPictureEnabled) { toast('当前环境不支持小窗播放'); return; }
    await v.requestPictureInPicture();
  } catch (e) { toast('小窗播放失败：' + (e && e.message || e)); }
}

// ---- 顶栏按钮绑定（点播控制条已由 ArtPlayer 接管）----
function bindPlayerControls() {
  $('#btnFullscreen').onclick = () => toggleFullscreen();
  $('#btnPiP').onclick = () => togglePiP();
  $('#btnDanmaku').onclick = () => toggleDanmaku();
  // 旧自写控制条虽已隐藏，保留绑定以便回退时仍能工作
  const video = artVideo();
  if (!video) return;
  const btnPP = $('#btnPP'); if (btnPP) btnPP.onclick = () => togglePlay();
  const rate = $('#pcRate'); if (rate) rate.onchange = (e) => { video.playbackRate = parseFloat(e.target.value) || 1; };
  const seek = $('#pcSeek'); if (seek) seek.oninput = (e) => {
    if (!video.duration || !isFinite(video.duration)) return;
    video.currentTime = (e.target.value / 1000) * video.duration;
  };
  const vol = $('#pcVol'); if (vol) vol.onclick = () => { video.muted = !video.muted; vol.textContent = video.muted ? '🔇' : '🔊'; };
  video.addEventListener('play', () => { if (btnPP) btnPP.textContent = '⏸'; });
  video.addEventListener('pause', () => { if (btnPP) btnPP.textContent = '▶'; });
}

$('#btnPlayerClose').onclick = () => {
  destroyArt();
  danmakuStop();
  $('#player').classList.add('hidden');
};

// ---------- 弹幕 ----------
// 设计（对齐影视仓习惯）：
//  · 总开关在设置面板；播放器右上角的「弹」按钮是当前播放源的独立开关
//  · 每个源的开关状态单独记忆（按源 URL 哈希存本地），切源自动切换
//  · 弹幕数据源：优先用配置里的 danmaku 字段；否则尝试常见的公开弹幕接口
//    （https://api.danmu.icu/?title=片名 或第三方弹幕接口），失败静默降级
const DANMAKU_APIS = [
  (name) => 'https://api.danmu.icu/?title=' + encodeURIComponent(name),
];
const danmakuState = {
  enabled: false,
  timer: null,
  items: [],
  idx: 0,
  layer: null,
  loadedFor: '',
};

function danmakuSourceKey(url) {
  const s = String(url || '');
  let h = 0;
  for (let i = 0; i < s.length; i++) { h = ((h << 5) - h + s.charCodeAt(i)) | 0; }
  return 'dm_' + (h >>> 0).toString(36);
}

// 每个源单独记忆开关状态
function danmakuPerSource() { return loadLS('ms_danmaku_sources', {}); }
function isDanmakuOnFor(url) {
  const map = danmakuPerSource();
  if (Object.prototype.hasOwnProperty.call(map, danmakuSourceKey(url))) return !!map[danmakuSourceKey(url)];
  return !!(state.settings && state.settings.danmaku);
}
function setDanmakuForSource(url, on) {
  const map = danmakuPerSource();
  map[danmakuSourceKey(url)] = !!on;
  saveLS('ms_danmaku_sources', map);
}
function syncDanmakuButton() {
  const btn = $('#btnDanmaku');
  if (!btn) return;
  const url = state.currentPlay && state.currentPlay.source;
  const on = !!url && isDanmakuOnFor(url);
  btn.classList.toggle('on', on);
  btn.textContent = on ? '弹 开' : '弹 关';
  btn.title = on ? '关闭当前片源的弹幕' : '开启当前片源的弹幕';
}
function toggleDanmaku() {
  const url = state.currentPlay && state.currentPlay.source;
  if (!url) { toast('尚未开始播放'); return; }
  const now = !isDanmakuOnFor(url);
  setDanmakuForSource(url, now);
  syncDanmakuButton();
  if (now) danmakuStart(url); else danmakuStop();
  toast(now ? '已开启弹幕' : '已关闭弹幕');
}

function danmakuStop() {
  if (danmakuState.timer) { clearInterval(danmakuState.timer); danmakuState.timer = null; }
  danmakuState.items = [];
  danmakuState.idx = 0;
  const layer = $('#danmakuLayer');
  if (layer) layer.innerHTML = '';
}

async function danmakuStart(url) {
  danmakuStop();
  const title = (state.currentPlay && state.currentPlay.title) || '';
  if (!title) return;
  const layer = $('#danmakuLayer');
  if (!layer) return;
  danmakuState.layer = layer;

  let list = [];
  // 1) 配置里显式指定的弹幕接口
  const cfgDm = state.config && state.config.danmaku;
  if (cfgDm && typeof cfgDm === 'string') {
    try {
      const r = await MS.httpGet(cfgDm.replace('{title}', encodeURIComponent(title)), { 'User-Agent': 'okhttp/3.15' }, 8000);
      const j = JSON.parse(r.body);
      list = (j.danmu || j.comments || j.data || []).map((d) => d.text || d.content || d.m || '').filter(Boolean);
    } catch (e) {}
  }
  // 2) 兜底：公开弹幕接口
  if (!list.length) {
    for (const mk of DANMAKU_APIS) {
      try {
        const r = await MS.httpGet(mk(title), { 'User-Agent': 'okhttp/3.15' }, 8000);
        const j = JSON.parse(r.body);
        list = (j.danmu || j.comments || j.data || []).map((d) => d.text || d.content || d.m || '').filter(Boolean);
        if (list.length) break;
      } catch (e) {}
    }
  }
  if (!list.length) { toast('未获取到弹幕数据'); syncDanmakuButton(); return; }

  danmakuState.items = list;
  danmakuState.loadedFor = url;
  const speed = Math.max(2, (state.settings && state.settings.danmakuSpeed) || 8);
  danmakuState.timer = setInterval(() => {
    if (danmakuState.idx >= danmakuState.items.length) danmakuState.idx = 0;
    danmakuEmit(danmakuState.items[danmakuState.idx++], speed);
  }, 900);
}

function danmakuEmit(text, speed) {
  const layer = danmakuState.layer || $('#danmakuLayer');
  if (!layer || !text) return;
  const s = state.settings || {};
  const stage = $('#playerStage');
  const W = stage ? stage.clientWidth : 900;
  const H = stage ? stage.clientHeight : 500;
  const el = document.createElement('div');
  el.className = 'danmaku-item';
  el.textContent = text;
  el.style.fontSize = (s.danmakuFontSize || 22) + 'px';
  el.style.opacity = String(s.danmakuOpacity != null ? s.danmakuOpacity : 0.85);
  const area = s.danmakuArea != null ? s.danmakuArea : 0.5;
  const top = 8 + Math.random() * Math.max(0, (H * area - 40));
  el.style.top = top + 'px';
  el.style.left = W + 'px';
  layer.appendChild(el);
  const dur = (W + 260) / (speed * 12);
  el.style.transition = 'transform ' + dur + 's linear';
  requestAnimationFrame(() => { el.style.transform = 'translateX(-' + (W + 260) + 'px)'; });
  setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, dur * 1000 + 400);
}

// ---------- search ----------
function renderSearch() {
  $('#content').innerHTML = '<div class="section-title">搜索 <small>在所有可用采集站中搜索（自动跳过失效站点）</small></div>' +
    '<div class="empty">在顶部搜索框输入关键词并回车，例如「短剧」「仙侠」</div>';
}
// v1.13.3：多站并发搜索。
// 旧版只搜 state.site 一个站，默认站一旦失效（实测 api.guangsuapi.com 整站返回空）
// 就显示「没有找到相关资源」，而其它站其实有结果也不去搜。改为遍历所有 CMS 站并发查询，
// 当前站排第一（结果优先展示），按 api 去重，逐站超时 8s，整体 12s 上限。
// 每条结果记住来源站（__siteKey），海报点击时用对应站点打开详情。
async function doSearch(kw) {
  if (!kw) return;
  kw = String(kw).trim();
  // v1.23：输入 2~12 个纯字母时按拼音首字母搜索。
  // 采集站接口只认中文关键词，先从本地拼音索引反查最多 7 个候选片名，
  // 再按候选词查站，并用拼音匹配过滤结果，避免返回一堆不相关片名。
  const pyMode = /^[A-Za-z]{2,12}$/.test(kw);
  const cands = pyMode ? pyCandidates(kw, 7) : [];
  const words = pyMode ? (cands.length ? cands.concat([kw]) : [kw]) : [kw];
  const myToken = ++doSearch._token;
  setView('search');
  const c = $('#content');
  const pyHint = pyMode
    ? (cands.length ? '拼音候选：' + esc(cands.join('、')) : '拼音索引尚无候选，将直接按字母查询；可先浏览首页建立索引')
    : '';
  c.innerHTML = '<div class="crumb">‹ 返回</div><div class="section-title">搜索「' + esc(kw) + '」<small><span class="spinner"></span>正在搜索所有采集站…</small></div>' +
    (pyHint ? '<div class="muted py-hint">' + pyHint + '</div>' : '') +
    '<div id="searchList" class="poster-grid"></div>';
  $('.crumb').onclick = renderSearch;

  // 参与搜索的站点：当前站优先 + 其余 CMS 站，按 api 去重（虎牙采集/虎牙HLS 同 api 只搜一次）
  const seenApi = {};
  let sites = [];
  const addSite = (s) => {
    if (!s || !isCMS(s)) return;
    const api = apiBase(s);
    if (seenApi[api]) return;
    seenApi[api] = 1;
    sites.push(s);
  };
  addSite(state.site);
  (state.sites || []).forEach(addSite);
  if (!sites.length) { toast('请先导入 CMS 采集站配置'); return; }

  // v1.17：先剔除处于休息期的失败源；若全部在休息则全用（宁可慢答不要无答）
  const allSites = sites;
  sites = benchActive(sites, 'search');
  const skipped = allSites.length - sites.length;   // 休息中、本轮跳过的站数

  // v1.14：渐进式聚合搜索 —— 每完成一个站就合并渲染，不等最慢的站。
  // 实测：5 站并发搜索，2 站挂起 12s 超时，但其余 3 站 46ms~2.7s 就返回了；
  // 旧版 Promise.all 要等满 12.6s 才显示结果，用户一直盯着转圈。
  // 改为「谁先回先用、边搜边显示」：首站返回通常 <1s 就能看到海报。
  const done = new Set();
  const okSiteKeys = new Set();
  const seenVod = {};
  const merged = [];
  const failedSites = new Set();

  const render = (final) => {
    // 用户已改关键词 / 切走视图 → 丢弃旧结果，避免回写覆盖
    if (myToken !== doSearch._token) return;
    const box = $('#searchList');
    if (!box) return;
    if (!merged.length) {
      if (!final) {
        box.innerHTML = '<div class="empty"><span class="spinner"></span>正在搜索 ' + sites.length + ' 个站点…</div>';
      } else {
        box.innerHTML = '<div class="empty">已搜索 ' + done.size + ' 个站点，未找到「' + esc(kw) + '」相关资源<br><span class="muted">' +
          (pyMode && !cands.length ? '拼音索引尚未建立，请先浏览首页或输入中文关键词' : '换个关键词试试，或稍后再搜') + '</span></div>';
      }
      $('.section-title small').textContent = done.size + '/' + sites.length + ' 站 · 0 条';
      return;
    }
    box.innerHTML = merged.map(posterHTML).join('');
    bindPosters(box, state.site);   // 每条海报按 __siteKey 用各自来源站打开详情
    $('.section-title small').textContent = okSiteKeys.size + '/' + sites.length + ' 站有结果 · ' + merged.length + ' 条' +
      (skipped ? ' · 跳过 ' + skipped + ' 个暂不可用源' : '') + (final ? '' : ' · 搜索中…');
  };

  // 拼音模式下只接纳与首字母/候选片名相关的结果
  const accept = (v) => {
    if (!pyMode || !cands.length) return true;
    const n = String(v.vod_name || '');
    return pyHas(n, kw) || cands.some((c) => n.indexOf(c) >= 0);
  };

  // 单站完成：合并去重后立刻渲染。当前站（sites[0]）的结果优先，用「到达顺序」即可近似。
  const onSite = (site, list, ok, word) => {
    if (myToken !== doSearch._token) return;
    done.add(site.key);
    if (ok && list.length) { okSiteKeys.add(site.key); benchAnswered(site.key, 'search'); }
    else if (!pyMode) failedSites.add(site);
    list.filter(accept).forEach((v) => {
      const k = String(v.vod_id) + '|' + String(v.vod_name || '');
      if (seenVod[k]) return;
      seenVod[k] = 1;
      v.__siteKey = site.key;
      v.__pyWord = word;
      merged.push(v);
    });
    render(false);
  };

  // 拼音模式按「候选词 × 站点」建任务，并发上限 4，避免一次打爆采集站触发限频
  const tasks = [];
  sites.forEach((s) => words.forEach((w) => tasks.push({ site: s, word: w })));
  const conc = pyMode ? Math.min(4, tasks.length) : tasks.length;
  let running = 0, nextIdx = 0, finished = 0, settled = false;
  const finish = () => {
    if (settled || myToken !== doSearch._token) return;
    settled = true;
    // v1.17：本轮有站成功，才把「返回空/失败」的站记一轮失败；全网都失败时不记（避免误伤）
    if (!pyMode && okSiteKeys.size > 0) failedSites.forEach((s) => benchFailed(s.key, 'search'));
    render(true);
  };
  const pump = () => {
    if (myToken !== doSearch._token) return;
    while (running < conc && nextIdx < tasks.length) {
      const t = tasks[nextIdx++];
      running++;
      cmsGet(join(apiBase(t.site), { ac: 'videolist', wd: t.word, pg: 1 }), 8000)
        .then((d) => onSite(t.site, Array.isArray(d.list) ? d.list : [], true, t.word))
        .catch(() => onSite(t.site, [], false, t.word))
        .then(() => {
          running--; finished++;
          if (finished >= tasks.length) finish(); else pump();
        });
    }
  };
  pump();

  // 总兜底：到点后把「搜索中」文案收尾；已拿到的数据保留，不再空白页
  setTimeout(finish, pyMode ? 20000 : 12000);
}
doSearch._token = 0;

// ---------- live ----------
let liveCache = null;
let liveStageObserver = null;   // v1.12：监听播放区尺寸变化
let liveState = {
  channels: [],     // 全部频道(已按名称去重、合并线路)
  chMap: null,     // id → 频道 索引（渲染 O(1) 查找）
  cats: [],         // [{source,name,channelIds:[]}]
  current: null,    // 当前频道对象
  lineIdx: 0,
  timeoutSec: +loadLS('ms_live_timeout', 8),
  decoder: loadLS('ms_live_decoder', 'hardware'),   // hardware | software | auto
  player: loadLS('ms_live_player', 'mpv'),          // mpv | vlc | potplayer（v1.11 起直播彻底走外部播放器，无内置）
  players: {},      // 检测到的外部播放器路径
  hls: null,
  timer: null,
  playing: false,
  collapsed: loadLS('ms_live_collapsed', {}),
  expanded: {},     // 分组是否已「展开其余」
  filter: '',
  embedded: false,  // v1.12：当前是否以内嵌方式播放（mpv 挂在壳内播放区）
  paused: false,    // 内嵌播放的暂停状态
  fullscreen: false,// 内嵌播放的全屏状态
  pip: false,       // v1.13.1：内嵌播放是否处于画中画（小窗）模式
  autoSwitch: loadLS('ms_live_auto_switch', true) !== false,  // v1.24：直播断流自动换源（默认开）
  _switchUntil: 0,  // v1.24：自动换源冷却窗口，避免旧 mpv 事件/轮询重复触发
  _playToken: 0,    // v1.24：每次开播递增，丢弃上一次播放的迟到事件
  _idleStreak: 0,
  _started: false,  // v1.25.2：本次播放是否已出过画面（避开启动期误判死）
  // v1.26：画面卡顿检测基准 + 全部线路失败后的轮转退避
  _lastPos: null,   // 上一次 time-pos
  _lastPosAt: 0,    // 上一次观测到 time-pos 前进的时间
  _cacheSince: 0,   // time-pos 不可读（缓冲）起始时间
  _autoRound: 0,    // 全部线路失败后的轮转轮次（退避 4s→8s→16s→30s）
  _retryTimer: null,// 轮转重试的待执行定时器
  // v1.13：线路健康缓存（参考 TVBox live-health.json），按 URL 存 {ok, ts}，避免每次进直播页全量重探
  health: loadLS('ms_live_health_v1', {}),
};
const LIVE_STALL_MS = 6000;       // v1.26：已起播后 time-pos 连续 6s 无前进 → 判画面卡住换源
const LIVE_RETRY_BASE_MS = 4000;  // v1.26：全部线路失败后的首次轮转等待
const LIVE_RETRY_MAX_MS = 30000;  // v1.26：轮转等待上限
const LIVE_HEALTH_TTL = 6 * 3600 * 1000;  // 6 小时内复用缓存结果
function saveLiveHealth() { saveLS('ms_live_health_v1', liveState.health); }
function healthFresh(u) {
  const h = liveState.health[u];
  return !!(h && Date.now() - h.ts < LIVE_HEALTH_TTL);
}
// 把探测结果写回内存+磁盘缓存，并同步到 ch.good（渲染层用）
function markLineHealth(ch, u, ok) {
  liveState.health[u] = { ok: !!ok, ts: Date.now() };
  ch.good = ch.good || {};
  ch.good[u] = !!ok;
}
function saveLiveSettings() {
  saveLS('ms_live_timeout', liveState.timeoutSec);
  saveLS('ms_live_decoder', liveState.decoder);
  saveLS('ms_live_player', liveState.player);
  saveLS('ms_live_collapsed', liveState.collapsed);
  saveLS('ms_live_auto_switch', liveState.autoSwitch);
  // 同步到主进程设置，跨重启保留
  saveSettings({
    liveTimeout: liveState.timeoutSec,
    liveDecoder: liveState.decoder,
    livePlayer: liveState.player,
    liveAutoSwitch: liveState.autoSwitch,
  });
}

function parseTVLines(text) {
  // 影视仓/TVBox 标准 TXT：分组行「组名,#genre#」+ 一行一条线路，同名频道会重复出现。
  // 必须按频道名合并成「一个频道多条线路」，否则列表里会出现几十个重名频道。
  const groups = []; let cur = null;
  const body = (text || '').replace(/^\uFEFF/, '');
  body.split(/\r?\n/).forEach((line) => {
    line = line.trim(); if (!line) return;
    if (/#genre#\s*$/.test(line)) {
      const name = line.replace(/,#genre#\s*$/, '').trim();
      cur = { name, items: [], _m: new Map() }; groups.push(cur); return;
    }
    const idx = line.indexOf(',');
    if (idx > 0 && cur) {
      const name = line.slice(0, idx).trim();
      const urls = line.slice(idx + 1).split(/[,#]/).map((u) => u.trim()).filter((u) => /^https?:\/\//i.test(u));
      if (!name || !urls.length) return;
      let it = cur._m.get(name);
      if (!it) { it = { name, urls: [] }; cur._m.set(name, it); cur.items.push(it); }
      urls.forEach((u) => { if (it.urls.indexOf(u) < 0) it.urls.push(u); });
    }
  });
  groups.forEach((g) => { delete g._m; });
  return groups.filter((g) => g.items.length);
}
function parseM3U(text) {
  // M3U 标准：一个 #EXTINF 后面可跟多条 URL（= 同一频道的多条线路）。
  // 必须把连续 URL 归到同一频道，否则同名频道被拆成多条、无法在左下角切换线路。
  // 同时按 group-title / #EXTGRP 建组，避免全部塞进一个「赛事轮播」。
  const groupMap = new Map();
  const groups = [];
  let pending = null;       // 当前频道的显示名
  let pendingGroup = null;  // 当前频道的分组名
  let curItem = null;       // 当前频道对象（连续 URL 都加进它的 urls）
  const getGroup = (name) => {
    let nm = name || '默认';
    // 上游 M3U 偶发某行字节截断，中文变 \uFFFD（如「影视轮⧉⧉⧉」）→ 按前缀并回正常组
    if (/\uFFFD/.test(nm)) {
      const clean = nm.replace(/\uFFFD/g, '');
      // 正常组名已存在时：畸形串去掉坏字节后与它互为包含关系即并回
      const hit = clean && Array.from(groupMap.keys()).find((k) => k !== nm && clean.length >= 2 && (k.indexOf(clean) >= 0 || clean.indexOf(k) >= 0));
      if (hit) nm = hit;
    }
    let g = groupMap.get(nm);
    if (!g) { g = { name: nm, items: [], _m: new Map() }; groupMap.set(nm, g); groups.push(g); }
    return g;
  };
  (text || '').replace(/^\uFEFF/, '').split(/\r?\n/).forEach((line) => {
    line = line.trim();
    if (/^#EXTGRP:/i.test(line)) { pendingGroup = line.replace(/^#EXTGRP:/i, '').trim(); return; }
    if (/^#EXTINF:/i.test(line)) {
      const mm = line.match(/group-title="([^"]*)"/i);
      pendingGroup = mm ? mm[1].trim() : pendingGroup;
      pending = line.replace(/^#EXTINF:[^,]*,/i, '').trim();
      curItem = null;   // 下一个频道，URL 不能并入上一个
      return;
    }
    if (line && !/^#/.test(line) && /^https?:\/\//i.test(line)) {
      const g = getGroup(pendingGroup);
      const name = (pendingGroup && pending && pending.indexOf(pendingGroup) >= 0)
        ? pending : (pending || ('频道' + (g.items.length + 1)));
      let it = g._m.get(name);
      if (!it) { it = { name, urls: [] }; g._m.set(name, it); g.items.push(it); }
      if (it.urls.indexOf(line) < 0) it.urls.push(line);
      curItem = it;
    }
  });
  groups.forEach((g) => { delete g._m; });
  return groups.filter((g) => g.items.length);
}
function normChannel(name) {
  return String(name || '').toUpperCase().replace(/[\s\-_—]/g, '')
    .replace(/(高清|超清|蓝光|HD|4K|1080P|720P)$/i, '').trim();
}

// 构建频道目录：同名频道只保留一个名字，多个源/分组的 URL 合并为“线路”
// 性能：分组内用 Set 去重（原来 channelIds.indexOf 在上千条分组里是 O(n²)）
function buildLiveCatalog() {
  const byName = new Map();
  const cats = [];
  Object.keys(liveCache || {}).forEach((src) => {
    (liveCache[src] || []).forEach((g) => {
      const cat = { source: src, name: g.name, channelIds: [], id: src + '|' + g.name };
      const seen = new Set();
      g.items.forEach((it) => {
        const key = normChannel(it.name);
        if (!key) return;
        let ch = byName.get(key);
        if (!ch) {
          ch = { id: 'ch' + byName.size, name: it.name, key, urls: [] };
          byName.set(key, ch);
        }
        it.urls.forEach((u) => { if (ch.urls.indexOf(u) < 0) ch.urls.push(u); });
        if (!seen.has(ch.id)) { seen.add(ch.id); cat.channelIds.push(ch.id); }
      });
      if (cat.channelIds.length) cats.push(cat);
    });
  });
  liveState.channels = Array.from(byName.values());
  liveState.cats = cats;
  // id → 频道 的索引，供渲染时 O(1) 查找
  const chMap = new Map();
  liveState.channels.forEach((c) => chMap.set(c.id, c));
  liveState.chMap = chMap;
}

async function ensureLiveData() {
  if (liveCache) return;
  const pending = {};

  // 直播源来自订阅配置的 lives（type=0 + url 指向 TXT / M3U 地址）。
  // 应用不再内置任何直播资源文件，因此必须从订阅里取；取不到就如实提示。
  const lives = (state.config && Array.isArray(state.config.lives)) ? state.config.lives : [];
  const tasks = [];
  lives.forEach((lv) => {
    if (!lv || !lv.url) return;
    if (lv.type != null && Number(lv.type) !== 0) return;   // 只有 type=0 的 TXT 直播源
    tasks.push((async () => {
      try {
        const r = await MS.httpGet(lv.url, { 'User-Agent': 'okhttp/3.15' }, 20000);
        if (!r || !r.body) return;
        const text = r.body;
        let groups = [];
        if (/^﻿?\s*#EXTM3U/i.test(text) || text.indexOf('#EXTINF') >= 0) groups = parseM3U(text);
        else groups = parseTVLines(text);
        if (groups.length) {
          pending[lv.name || lv.url] = groups;
        }
      } catch (e) {
        console.warn('[live] 拉取失败', lv.name || lv.url, e && e.message);
      }
    })());
  });

  if (tasks.length) await Promise.all(tasks);

  // 订阅里没有 lives 或全部拉取失败时，退回本地 config 目录（若用户手动放了文件）
  if (!Object.keys(pending).length) {
    for (const name of ['TVLives.txt', 'BiliLive.txt', 'LiveSports.txt']) {
      try {
        const txt = await MS.readConfig(name);
        const g = parseTVLines(txt);
        if (g.length) pending[name] = g;
      } catch (e) {}
    }
  }

  liveCache = pending;
  buildLiveCatalog();
  try { liveState.players = await MS.detectPlayers(); } catch (e) { liveState.players = {}; }
}

// 线路健康探测：并发抽测每条线路，标记可用/失效，播放时优先走可用线路。
// v1.13：先吃缓存（6h 内不过期），只对「没探过 / 已过期」的线路真正发请求；
// 结果同时写回 ch.good 与持久化缓存，下次进直播页不必全量重探。
async function probeLiveLines(opts) {
  const force = !!(opts && opts.force);
  const all = [];
  liveState.channels.forEach((ch) => ch.urls.forEach((u) => all.push({ ch, u })));
  if (!all.length) return;
  // 缓存命中：直接回填 ch.good，不重复探测
  let cached = 0;
  all.forEach((item) => {
    if (!force && healthFresh(item.u)) {
      const h = liveState.health[item.u];
      item.ch.good = item.ch.good || {};
      item.ch.good[item.u] = !!h.ok;
      cached++;
      item._skip = true;
    }
  });
  const todo = all.filter((x) => !x._skip);
  if (!todo.length) {
    if (cached) saveLiveHealth();
    return;
  }
  liveState.probing = true;
  const CONC = 8;
  let idx = 0;
  const worker = async () => {
    while (idx < todo.length) {
      const item = todo[idx++];
      let ok = false;
      try {
        const r = await MS.probeStream(item.u);
        ok = !!(r && r.ok && !r.is404 && !r.isHtml);
      } catch (e) { ok = false; }
      markLineHealth(item.ch, item.u, ok);
    }
  };
  await Promise.all(Array.from({ length: CONC }, worker));
  liveState.probing = false;
  saveLiveHealth();
  renderLiveTree();
}

// 点频道时的懒体检：若该频道所有线路都没有新鲜缓存，就只探这一条频道的几条线路
// （TVBox 的「点开才探」策略），探完把 good 落到 ch.good 供选线用。不阻塞主流程太久。
async function probeChannelLazy(ch) {
  if (!ch || !ch.urls || !ch.urls.length) return;
  const todo = ch.urls.filter((u) => !healthFresh(u));
  if (!todo.length) {
    ch.good = ch.good || {};
    ch.urls.forEach((u) => { ch.good[u] = !!liveState.health[u].ok; });
    return;
  }
  await Promise.all(todo.map(async (u) => {
    let ok = false;
    try {
      const r = await MS.probeStream(u);
      ok = !!(r && r.ok && !r.is404 && !r.isHtml);
    } catch (e) {}
    markLineHealth(ch, u, ok);
  }));
  saveLiveHealth();
}

function renderLive() {
  const c = $('#content');
  // v1.25：换源判定超时可选（落盘 ms_live_timeout / settings.liveTimeout）
  const topts = [5, 8, 12, 15, 20, 30];
  if (topts.indexOf(liveState.timeoutSec) < 0) topts.push(liveState.timeoutSec);
  topts.sort((a, b) => a - b);
  c.innerHTML =
    '<div class="live-wrap">' +
      '<aside class="live-cats">' +
        '<div class="live-cats-head">📺 频道分类 <small id="liveChCount"></small></div>' +
        '<input id="liveFilter" class="live-filter" placeholder="搜索频道名…" autocomplete="off">' +
        '<div id="liveTree" class="live-tree"></div>' +
      '</aside>' +
      '<section class="live-main">' +
        '<div class="live-bar">' +
          '<div class="live-now" id="liveNow">选择一个频道开始观看</div>' +
          '<div class="live-settings">' +
            '<label>解码 <select id="setDecoder" class="mini-sel">' +
              '<option value="hardware"' + (liveState.decoder === 'hardware' ? ' selected' : '') + '>硬件优先</option>' +
              '<option value="software"' + (liveState.decoder === 'software' ? ' selected' : '') + '>软件兼容</option>' +
              '<option value="auto"' + (liveState.decoder === 'auto' ? ' selected' : '') + '>自动</option>' +
            '</select></label>' +
            '<label>播放器 <select id="setPlayer" class="mini-sel">' +
              (liveState.players.mpv ? '<option value="mpv"' + (liveState.player === 'mpv' ? ' selected' : '') + '>mpv(轻快)</option>' : '') +
              (liveState.players.vlc ? '<option value="vlc"' + (liveState.player === 'vlc' ? ' selected' : '') + '>VLC</option>' : '') +
              (liveState.players.potplayer ? '<option value="potplayer"' + (liveState.player === 'potplayer' ? ' selected' : '') + '>PotPlayer</option>' : '') +
              (!liveState.players.mpv && !liveState.players.vlc && !liveState.players.potplayer
                ? '<option value="">未检测到播放器</option>' : '') +
            '</select></label>' +
            '<button id="btnProbe" class="mini-btn" title="并发探测每条线路是否可播">🔍 检测线路</button>' +
          '</div>' +
        '</div>' +
        '<div class="live-screen live-external" id="liveScreen">' +
          '<video id="liveVideo" playsinline class="hidden"></video>' +
          '<div class="live-external-panel">' +
            '<div class="live-external-icon">▶️</div>' +
          '</div>' +
        '</div>' +
        // v1.12：播放区被原生承载窗口覆盖，区内 DOM 不可见 → 状态提示一律放到区外
        // v1.24：移除常驻说明文字，只保留动态播放状态胶囊；故障/自动换源走短暂 toast
        '<div class="live-msgline">' +
          '<span id="liveMsg" class="live-msg-inline hidden"></span>' +
          '<span class="live-state-chip hidden" id="liveStateChip"></span>' +
        '</div>' +
        // v1.22：按钮移出画面，常显在播放区下方的文档流工具栏里。
        // 原生 mpv 子窗口会盖住播放区内所有 DOM，贴在画面上的浮层按钮既挡画面
        // 又在全屏时失效；区外按钮始终可点，是唯一可靠的交互入口。
        '<div class="live-tools" id="liveTools">' +
          '<button id="btnLiveFullscreen" class="mini-btn" title="全屏播放（或双击画面，Esc 退出）">⛶ 全屏</button>' +
          '<button id="btnLivePiP" class="mini-btn" title="画中画：把画面缩到右下角悬浮">⧉ 小窗</button>' +
          '<label class="live-auto-switch" title="线路起不来或播放中断时，自动切到下一条线路"><input type="checkbox" id="swLiveAutoSwitch"' +
            (liveState.autoSwitch ? ' checked' : '') + '> 自动换源</label>' +
          '<label class="live-timeout" title="起播等待上限：换源前最多等这么久出画面（tsfile 类慢源首帧可能要 5~20 秒）；播放中连续 3 次(4.5s)无画面也会换源；另有 3s 换源冷却"><span>换源超时</span>' +
            '<select id="selLiveTimeout">' +
              topts.map((n) => '<option value="' + n + '"' + (Number(liveState.timeoutSec) === n ? ' selected' : '') + '>' + n + 's</option>').join('') +
            '</select></label>' +
        '</div>' +
        '<div class="live-lines" id="liveLines"></div>' +
      '</section>' +
    '</div>';
  $('#liveChCount').textContent = '(' + liveState.channels.length + ')';
  renderLiveTree();

  $('#liveFilter').addEventListener('input', (e) => { liveState.filter = e.target.value.trim(); renderLiveTree(); });
  const swAuto = $('#swLiveAutoSwitch');
  if (swAuto) swAuto.onchange = (e) => {
    liveState.autoSwitch = !!e.target.checked;
    saveLiveSettings();
    toast(liveState.autoSwitch ? '已开启直播自动换源' : '已关闭直播自动换源');
  };
  const selTo = $('#selLiveTimeout');
  if (selTo) selTo.onchange = (e) => {
    liveState.timeoutSec = Number(e.target.value) || 8;
    saveLiveSettings();
    toast('直播换源判定超时：' + liveState.timeoutSec + ' 秒');
  };
  $('#setDecoder').onchange = (e) => { liveState.decoder = e.target.value; saveLiveSettings(); toast('解码方式：' + e.target.selectedOptions[0].text); if (liveState.current) livePlay(liveState.lineIdx); };
  $('#setPlayer').onchange = (e) => {
    if (!e.target.value) { toast('未检测到播放器，请把 mpv 放到 D:\\MediaShellPlayers\\mpv.exe'); return; }
    liveState.player = e.target.value; saveLiveSettings();
    toast('播放器：' + e.target.selectedOptions[0].text);
    if (liveState.current) livePlay(liveState.lineIdx);
  };
  const bp = $('#btnProbe');
  if (bp) bp.onclick = async () => {
    if (liveState.probing) return;
    bp.disabled = true; bp.textContent = '检测中…';
    await probeLiveLines({ force: true });  // 手动点「检测线路」= 强制全量重探，不吃缓存
    bp.disabled = false; bp.textContent = '🔍 检测线路';
    const total = liveState.channels.reduce((a, c) => a + c.urls.length, 0);
    let ok = 0;
    liveState.channels.forEach((c) => c.urls.forEach((u) => { if (c.good && c.good[u]) ok++; }));
    toast('检测完成：' + ok + '/' + total + ' 条线路可播');
  };
  bindLiveControls();

  // v1.12：播放区尺寸/位置变化时同步给主进程，让内嵌视频跟着播放区走
  if (window.ResizeObserver) {
    try {
      const ro = new ResizeObserver(() => { reportLiveStageRect(); });
      const sc = $('#liveScreen');
      if (sc) ro.observe(sc);
      liveStageObserver = ro;
    } catch (e) {}
  }
  window.addEventListener('resize', reportLiveStageRect);
  // 离开直播页时关掉内嵌播放器
  liveState._cleanup = () => {
    window.removeEventListener('resize', reportLiveStageRect);
    if (liveStageObserver) { try { liveStageObserver.disconnect(); } catch (e) {} liveStageObserver = null; }
  };

  (async () => {
    const box = $('#liveTree');
    // 注意：不能用「box.children.length」判断是否已加载 —— renderLiveTree() 早已写入
    // 「无匹配频道」占位符，会让该条件恒为 false，导致 ensureLiveData() 永远不执行
    // （表现为直播列表匹配不到任何资源）。这里改用 liveCache 是否已初始化来判断。
    if (box && !liveCache) {
      box.innerHTML = '<div class="empty"><span class="spinner"></span>加载直播列表…</div>';
      await ensureLiveData();
      $('#liveChCount').textContent = '(' + liveState.channels.length + ')';
      renderLiveTree();
    }
  })();
}

// 直播树渲染：频道量可达数千，需避免 O(n²) 查找与全量 DOM 构建
// 1) 用 Map 做 id→频道 索引（原来 channels.find() 每次 O(n)，嵌套后 O(n²)）
// 2) 事件委托替代逐个绑定 onclick（原来要给 3000+ 个节点挂监听器）
// 3) 每个分组默认只渲染前 N 个，其余折叠为「展开其余 X 个」，按需渲染
const LIVE_PAGE_SIZE = 60;

function renderLiveTree() {
  const box = $('#liveTree'); if (!box) return;
  const kw = normChannel(liveState.filter);
  const chMap = liveState.chMap || new Map();
  const matches = (ch) => !ch || !kw || normChannel(ch.name).indexOf(kw) >= 0;
  const expanded = liveState.expanded || (liveState.expanded = {});
  let html = '';
  liveState.cats.forEach((cat) => {
    const ids = [];
    for (let i = 0; i < cat.channelIds.length; i++) {
      const ch = chMap.get(cat.channelIds[i]);
      if (matches(ch)) ids.push(ch);
    }
    if (!ids.length) return;
    const collapsed = !!liveState.collapsed[cat.id];
    html += '<div class="live-cat"><div class="live-cat-head" data-cat="' + esc(cat.id) + '">' +
      '<span class="caret">' + (collapsed ? '▸' : '▾') + '</span>' + esc(cat.name) +
      '<small>(' + ids.length + ')</small></div>';
    if (!collapsed) {
      const isAll = !!expanded[cat.id] || !!kw;   // 搜索时直接全量显示结果
      // 搜索结果过多时也要限量，避免一次渲染上万个节点
      const cap = kw ? 300 : LIVE_PAGE_SIZE;
      const show = isAll ? ids.slice(0, cap) : ids.slice(0, LIVE_PAGE_SIZE);
      html += '<div class="live-ch-list">';
      show.forEach((ch) => {
        const active = liveState.current && liveState.current.id === ch.id;
        // 探测后显示可用线路数
        let badge = ch.urls.length + '路';
        if (ch.good) {
          const okN = ch.urls.filter((u) => ch.good[u]).length;
          badge = okN + '/' + ch.urls.length + '路';
        }
        const dead = ch.good && ch.urls.every((u) => !ch.good[u]);
        html += '<div class="live-ch' + (active ? ' active' : '') + (dead ? ' dead' : '') + '" data-id="' + ch.id + '" title="' + esc(ch.urls[0] || '') + '">' +
          esc(ch.name) + '<small>' + badge + '</small></div>';
      });
      if (!isAll && ids.length > LIVE_PAGE_SIZE) {
        html += '<div class="live-more" data-more="' + esc(cat.id) + '">展开其余 ' + (ids.length - LIVE_PAGE_SIZE) + ' 个 ›</div>';
      } else if (kw && ids.length > cap) {
        html += '<div class="live-more muted" title="结果过多，仅显示前 ' + cap + ' 个">仅显示前 ' + cap + ' 个（共 ' + ids.length + '）</div>';
      }
      html += '</div>';
    }
    html += '</div>';
  });
  box.innerHTML = html || (liveState.cats.length
    ? '<div class="empty">无匹配频道</div>'
    : '<div class="empty" style="line-height:2">当前订阅未提供直播源。<br>可在影视仓配置中增加 <b>lives</b>（type=0，url 指向 TXT/M3U 直播列表）。</div>');

  // 事件委托：只绑 3 个监听器，而不是给每个频道节点单独绑
  box.onclick = (e) => {
    const head = e.target.closest('.live-cat-head');
    if (head) {
      const id = head.dataset.cat;
      liveState.collapsed[id] = !liveState.collapsed[id];
      saveLiveSettings(); renderLiveTree();
      return;
    }
    const more = e.target.closest('.live-more');
    if (more) {
      liveState.expanded[more.dataset.more] = true;
      renderLiveTree();
      return;
    }
    const el = e.target.closest('.live-ch');
    if (!el) return;
    const ch = chMap.get(el.dataset.id);
    if (!ch) return;
    liveStop();
    // v1.13 懒体检：点频道时先看缓存/已探结果，没有才现场探这一条频道（TVBox 策略）
    const hasFresh = ch.urls.some((u) => healthFresh(u));
    const pickIdx = () => {
      let i = 0;
      if (ch.good) { const g = ch.urls.findIndex((u) => ch.good[u]); if (g >= 0) i = g; }
      return i;
    };
    if (!hasFresh) {
      const now = $('#liveNow'); if (now) now.textContent = ch.name + '（体检中…）';
      probeChannelLazy(ch).then(() => livePlayChannel(ch, pickIdx()));
    } else {
      livePlayChannel(ch, pickIdx());
    }
    renderLiveTree();
  };
}

function livePlay(lineIdx) {
  if (liveState.current) livePlayChannel(liveState.current, lineIdx);
}
function liveStop() {
  clearTimeout(liveState.timer); liveState.timer = null;
  // v1.26：离开/切台时取消待执行的轮转重试，避免走了还自动开播
  if (liveState._retryTimer) { clearTimeout(liveState._retryTimer); liveState._retryTimer = null; }
  // 关掉本壳启动的外部播放器窗口，避免换频道/离开直播页后 mpv 残留、多个窗口并存
  try { if (MS.stopExternal) MS.stopExternal(); } catch (e) {}
  // v1.12：同时销毁内嵌承载窗口与内嵌的 mpv（否则会留下一个空的黑框）
  try { if (MS.liveEmbedStop) MS.liveEmbedStop(); } catch (e) {}
  stopEmbedStatePoll();
  liveState.embedded = false;
  liveState.paused = false;
  liveState.fullscreen = false;
  updateLiveFsButton();
  // v1.13.1：离开/切台时也复位小窗状态（承载窗口会被销毁，主进程 embedPip 同步归零）
  if (liveState.pip) { try { if (MS.liveEmbedPip) MS.liveEmbedPip(false); } catch (e) {} }
  liveState.pip = false;
  const v = $('#liveVideo');
  if (v) { try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) {} }
  if (liveState.hls) { try { liveState.hls.destroy(); } catch (e) {} liveState.hls = null; }
  liveState.playing = false;
  const msg = $('#liveMsg'); if (msg) msg.classList.add('hidden');
  const cp = $('#liveCenterPlay'); if (cp) cp.classList.add('hidden');
  const chip = $('#liveStateChip'); if (chip) { chip.classList.add('hidden'); chip.textContent = ''; }
  const panel = $('.live-external-panel');
  if (panel) panel.classList.remove('hidden');
}
// ---- 直播播放器控制（对齐点播体验：单击暂停/恢复、双击全屏、⛶全屏/⧉小窗）----
// 中央图标不再常驻：仅暂停瞬间短暂闪现，播放中自动隐藏。
function liveFlashIcon(paused) {
  // v1.12 内嵌模式：承载窗口是原生层，会盖住播放区内的所有 DOM，
  // 画面上的反馈交给 mpv 自己的 OSD（show-text），壳内只更新区外的状态条。
  if (liveState.embedded) {
    liveUpdateStateChip(paused);
    try { if (MS.liveEmbedCmd) MS.liveEmbedCmd(['show-text', paused ? '已暂停' : '继续播放', 900]); } catch (e) {}
    return;
  }
  const cp = $('#liveCenterPlay'); if (!cp) return;
  cp.textContent = paused ? '▶' : '⏸';
  cp.classList.remove('hidden');
  cp.classList.add('show');
  clearTimeout(cp._t);
  cp._t = setTimeout(() => { cp.classList.remove('show'); cp.classList.add('hidden'); }, paused ? 900 : 420);
}
// v1.12：播放区外的播放状态条（内嵌模式下唯一可见的播放反馈）
function liveUpdateStateChip(paused) {
  const chip = $('#liveStateChip');
  if (!chip) return;
  if (!liveState.playing || !liveState.embedded) { chip.classList.add('hidden'); chip.textContent = ''; return; }
  chip.classList.remove('hidden');
  const fs = liveState.fullscreen ? ' · 全屏' : '';
  const pip = liveState.pip ? ' · ⧉小窗' : '';
  chip.textContent = paused ? '⏸ 已暂停（单击画面恢复）' : '▶ 播放中 · mpv 硬解内嵌' + fs + pip;
}

// 轮询内嵌 mpv 的真实状态：全屏/暂停由 mpv 自己说了算（比如用户按 ESC 退全屏），
// 壳里的状态条必须跟着变，否则会误导用户。
// v1.24：叠加断流检测 —— mpv 启动后并不代表视频真能播，死链会出现 core-idle=true /
// eof-reached=true；据此自动切下一条线路（与 end-file 事件互补）。
function startEmbedStatePoll() {
  stopEmbedStatePoll();
  const startedAt = Date.now();
  const token = liveState._playToken;
  // v1.25.2：换源超时 = 起播等待上限（5~30s，默认 8s）。宽限期内只等不判死。
  const graceMs = Math.max(5000, Math.min(30000, (liveState.timeoutSec || 8) * 1000));
  liveState._idleStreak = 0;
  liveState._started = false;   // v1.25.2：是否已真正出过画面（观测到 core-idle 变 false）
  // v1.26：卡顿检测基准重置（每次开播/换线重新计时）
  liveState._lastPos = null;
  liveState._lastPosAt = 0;
  liveState._cacheSince = 0;
  liveState._poll = setInterval(async () => {
    if (!liveState.embedded || !liveState.playing || !MS.liveEmbedQuery) return;
    if (token !== liveState._playToken) return;
    if (Date.now() < liveState._switchUntil) return;  // 自动换源冷却期，避免重复触发
    try {
      // v1.22：全屏由承载窗口（父窗口）实现，读主进程状态而不是 mpv 的 fullscreen 属性
      const info = MS.liveEmbedInfo ? await MS.liveEmbedInfo() : null;
      if (info && info.fullscreen != null) liveState.fullscreen = !!info.fullscreen;
      if (info && info.pip != null) liveState.pip = !!info.pip;
      const [p, idle, eof, tpos, pfc] = await Promise.all([
        MS.liveEmbedQuery('pause'),
        MS.liveEmbedQuery('core-idle'),
        MS.liveEmbedQuery('eof-reached'),
        MS.liveEmbedQuery('time-pos'),
        MS.liveEmbedQuery('paused-for-cache'),
      ]);
      if (token !== liveState._playToken) return;
      if (p && p.value != null) liveState.paused = !!p.value;
      liveUpdateStateChip(liveState.paused);
      if (!liveState.autoSwitch || liveState.paused) {
        liveState._idleStreak = 0;
        liveState._lastPos = null; liveState._lastPosAt = 0; liveState._cacheSince = 0;
        return;
      }
      const idleNow = !!(idle && idle.value === true);
      const eofNow = !!(eof && eof.value === true);
      if (!idleNow && !eofNow) {
        // core-idle=false 说明已真正开始播放（出过画面）
        if (!liveState._started) {
          liveState._started = true;
          liveState._autoRound = 0;   // v1.26：出画面即视为成功，轮转退避清零
        }
        liveState._idleStreak = 0;
        // v1.26：画面卡住检测 —— 已起播后 mpv 可能既不 core-idle 也不 eof（流卡在最后一帧、
        // 或反复缓冲），旧轮询只看 idle/eof 会一直"不管"。用 time-pos 是否前进判断：
        // 连续 LIVE_STALL_MS(6s) 无前进（或回退/不动）即判卡住并自动换源。
        const now = Date.now();
        const pos = tpos && typeof tpos.value === 'number' && isFinite(tpos.value) ? tpos.value : null;
        const forCache = !!(pfc && pfc.value === true);
        if (pos != null) {
          liveState._cacheSince = 0;
          if (liveState._lastPos == null || Math.abs(pos - liveState._lastPos) >= 0.2) {
            liveState._lastPos = pos;
            liveState._lastPosAt = now;
            return;
          }
          const stalled = now - (liveState._lastPosAt || now);
          if (stalled >= LIVE_STALL_MS) {
            liveAutoNextLine(liveState.current, liveState.lineIdx, liveState._autoTried,
              '画面卡住 ' + Math.round(stalled / 1000) + 's');
            stopEmbedStatePoll();
          }
          return;
        }
        // time-pos 不可读：缓冲中（paused-for-cache）或流已失去可播位置；持续为真也算卡住
        // 停滞起点优先取最后一次确认前进的时刻（_lastPosAt），检测总停滞时长更准时
        if (!liveState._cacheSince) liveState._cacheSince = liveState._lastPosAt || now;
        const stalled = now - liveState._cacheSince;
        if (stalled >= LIVE_STALL_MS) {
          liveAutoNextLine(liveState.current, liveState.lineIdx, liveState._autoTried,
            (forCache ? '缓冲卡住 ' : '画面卡住 ') + Math.round(stalled / 1000) + 's');
          stopEmbedStatePoll();
        }
        return;
      }
      const elapsed = Date.now() - startedAt;
      if (!liveState._started) {
        // v1.25.2：启动阶段 core-idle 从进程启动到首帧一直为 true（tsfile 类源实测首帧 5~21s，
        // 首个切片常无 SPS/PPS → non-existing PPS）。旧逻辑宽限期内 2 次(3s)就判死，
        // 会把能播的慢源直接换走。现在宽限期内只等不判死，等满「换源超时」仍无画面才换线。
        if (elapsed < graceMs) { liveState._idleStreak = 0; return; }
        liveAutoNextLine(liveState.current, liveState.lineIdx, liveState._autoTried,
          '起播超时(' + Math.round(elapsed / 1000) + 's)');
        stopEmbedStatePoll();
        return;
      }
      liveState._idleStreak = (liveState._idleStreak || 0) + 1;
      // 播放中连续 3 次(4.5s)无画面才判中断，抗短暂缓冲
      if (liveState._idleStreak >= 3) {
        liveAutoNextLine(liveState.current, liveState.lineIdx, liveState._autoTried, '播放中断');
        stopEmbedStatePoll();
      }
    } catch (e) {}
  }, 1500);
}
function stopEmbedStatePoll() {
  if (liveState._poll) { clearInterval(liveState._poll); liveState._poll = null; }
}
function liveTogglePlay() {
  // v1.12 内嵌模式：控制命令通过 IPC 转给内嵌的 mpv
  if (liveState.embedded && MS.liveEmbedCmd) {
    const paused = !liveState.paused;
    MS.liveEmbedCmd(['set', 'pause', paused ? 'yes' : 'no']).then((r) => {
      if (r && r.error) { toast('控制内嵌播放器失败：' + r.error); return; }
      liveState.paused = paused;
      liveFlashIcon(paused);
    });
    return;
  }
  const v = $('#liveVideo'); if (!v || !v.src) return;
  if (v.paused) { v.play().catch(() => {}); liveFlashIcon(false); }
  else { v.pause(); liveFlashIcon(true); }
}
function liveToggleFullscreen() {
  // v1.13.1：小窗模式下先还原到播放区再全屏，避免对悬浮小窗发全屏导致画面异常
  if (liveState.pip && MS.liveEmbedPip) {
    MS.liveEmbedPip(false).then(() => { liveState.pip = false; liveToggleFullscreen(); });
    return;
  }
  // v1.22：内嵌模式全屏改由承载窗口（父窗口）铺满屏幕实现。
  // 旧实现给 mpv 发 `set fullscreen yes`，但 mpv 是 --wid 嵌入的子窗口，
  // 被父窗口裁剪回播放区大小 → 按钮点了画面不变。子窗口自己无法真全屏。
  if (liveState.embedded && MS.liveEmbedFullscreen) {
    const fs = !!liveState.fullscreen;
    MS.liveEmbedFullscreen(!fs).then((r) => {
      if (r && r.error) { toast('全屏切换失败：' + r.error); return; }
      liveState.fullscreen = !fs;
      // 双击时 click 会先触发一次暂停，进全屏顺手恢复播放
      if (!fs) {
        liveState.paused = false;
        if (MS.liveEmbedCmd) MS.liveEmbedCmd(['set', 'pause', 'no']).catch(() => {});
      }
      updateLiveFsButton();
      liveUpdateStateChip(liveState.paused);
      toast(fs ? '已退出全屏' : '已全屏播放（按 Esc 或双击画面退出）');
    }).catch(() => { toast('全屏切换失败'); });
    return;
  }
  const screen = $('#liveScreen'); if (!screen) return;
  try {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (screen.requestFullscreen) screen.requestFullscreen();
    else toast('当前环境不支持全屏');
  } catch (e) { toast('全屏切换失败：' + (e && e.message || e)); }
}
async function liveTogglePiP() {
  // v1.13.1：内嵌 mpv 模式下 #liveVideo 是隐藏的、根本没在播，HTML video PiP 不可用。
  // 改为让主进程把 mpv 的承载窗口置顶 + 缩到右下角（画面连续、不重启 mpv）。
  if (liveState.embedded && MS.liveEmbedPip) {
    try {
      const r = await MS.liveEmbedPip(!liveState.pip);
      if (r && r.error) { toast('小窗切换失败：' + r.error); return; }
      liveState.pip = !!(r && r.pip != null ? r.pip : !liveState.pip);
      toast(liveState.pip ? '已切到小窗（右下角悬浮，再点「小窗」还原）' : '已退出小窗，画面回到播放区');
      liveUpdateStateChip(liveState.paused);
    } catch (e) { toast('小窗切换失败：' + (e && e.message || e)); }
    return;
  }
  // 非内嵌（独立播放器/内置 video）才走 HTML PiP 兜底
  const v = $('#liveVideo'); if (!v || !v.src) { toast('请先开始播放，再用小窗'); return; }
  try {
    if (document.pictureInPictureElement) { await document.exitPictureInPicture(); return; }
    if (!document.pictureInPictureEnabled) { toast('当前环境不支持小窗播放'); return; }
    await v.requestPictureInPicture();
  } catch (e) { toast('小窗播放失败：' + (e && e.message || e)); }
}
// v1.13.5：区外兜底工具栏的显隐。v1.22 起浮层不再显示，区外工具栏常显。
function liveSetToolsFallback(show) {
  const t = $('#liveTools');
  if (t) t.classList.toggle('off', !show);
}
// v1.22：区外「全屏」按钮随状态改文案，避免全屏时按钮还写着「全屏」
function updateLiveFsButton() {
  const b = $('#btnLiveFullscreen');
  if (!b) return;
  b.textContent = liveState.fullscreen ? '⛶ 退出全屏' : '⛶ 全屏';
  b.classList.toggle('on', !!liveState.fullscreen);
}

function bindLiveControls() {
  const screen = $('#liveScreen'); const v = $('#liveVideo');
  if (!screen || !v) return;
  // 单击画面暂停/恢复（点线路条与工具栏按钮不触发）
  screen.addEventListener('click', (e) => {
    if (e.target.closest('.live-lines') || e.target.closest('.live-tools')) return;
    liveTogglePlay();
  });
  screen.addEventListener('dblclick', (e) => {
    if (e.target.closest('.live-lines') || e.target.closest('.live-tools')) return;
    liveToggleFullscreen();
  });
  const bf = $('#btnLiveFullscreen'); if (bf) bf.onclick = (e) => { e.stopPropagation(); liveToggleFullscreen(); };
  const bp = $('#btnLivePiP'); if (bp) bp.onclick = (e) => { e.stopPropagation(); liveTogglePiP(); };
  // v1.13.5：右下角浮层窗口的按钮 → 主进程转发过来 → 执行对应动作。
  // 浮层是独立 BrowserWindow，鼠标事件到不了本页，必须走 IPC。
  if (MS.onLiveOverlayAction) {
    MS.onLiveOverlayAction((action) => {
      if (action === 'fullscreen') liveToggleFullscreen();
      else if (action === 'pip') liveTogglePiP();
    });
  }
  // v1.22：Esc 由 Electron 退出主窗口全屏后，主进程把状态同步回来
  if (MS.onLiveEmbedFullscreenChanged) {
    MS.onLiveEmbedFullscreenChanged((on) => {
      liveState.fullscreen = !!on;
      updateLiveFsButton();
      liveUpdateStateChip(liveState.paused);
    });
  }
  // v1.24：mpv 断流/播放结束（非主动停播）→ 自动换下一条线路
  if (MS.onLiveEmbedEvent) {
    MS.onLiveEmbedEvent((ev) => {
      if (!ev || ev.event !== 'end-file') return;
      if (!liveState.autoSwitch || !liveState.playing || !liveState.embedded) return;
      if (Date.now() < liveState._switchUntil) return;
      const ch = liveState.current;
      if (!ch || ch.urls.length < 2) return;
      liveAutoNextLine(ch, liveState.lineIdx, liveState._autoTried, '播放中断(' + (ev.reason || 'eof') + ')');
    });
  }
  // v1.25：Esc 只做「退全屏」，绝不能 toggle —— 与 main 的 leave-full-screen 同时触发时会重新进全屏；
  // 单例绑定，避免每次 renderLive() 累积 document 监听器。
  if (!bindLiveControls._escBound) {
    bindLiveControls._escBound = true;
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && liveState.fullscreen) {
        liveState.fullscreen = false;
        updateLiveFsButton();
        if (MS.liveEmbedFullscreen) MS.liveEmbedFullscreen(false).catch(() => {});
      }
    }, true);
  }
  // 播放中隐藏中央图标；暂停时短暂闪现（不常驻）
  v.addEventListener('play', () => { const cp = $('#liveCenterPlay'); if (cp) cp.classList.add('hidden'); });
  v.addEventListener('pause', () => { if (liveState.playing) liveFlashIcon(true); });
}

// v1.24：直播页不再常驻说明/状态文字，统一走 2.2s 自动消失的 toast
function liveShowMsg(text) {
  toast(text);
}
function livePlayChannel(ch, lineIdx, tried) {
  // v1.26：手动切台/点线路传 undefined → 新会话（退出退避轮次）；自动换线/轮转重试继续沿用轮次
  const isManual = !tried;
  if (liveState._retryTimer) { clearTimeout(liveState._retryTimer); liveState._retryTimer = null; }
  liveStop();
  if (isManual) { liveState._autoRound = 0; liveState._switchUntil = 0; }   // 手动新会话不受旧换源冷却影响
  // v1.13：失败自动换线——tried 记录本次已尝试的线路下标，避免来回死循环
  // v1.24：把 tried 挂到 liveState，让断流轮询/end-file 触发的换线也共享同一份累积集合
  tried = tried || new Set();
  liveState._autoTried = tried;
  tried.add(lineIdx);
  liveState._playToken = (liveState._playToken || 0) + 1;
  liveState._idleStreak = 0;
  liveState._lastPos = null; liveState._lastPosAt = 0; liveState._cacheSince = 0;
  liveState.current = ch;
  liveState.lineIdx = lineIdx;
  const now = $('#liveNow'); if (now) now.textContent = ch.name;
  const linesBox = $('#liveLines');
  if (linesBox) {
    linesBox.innerHTML = ch.urls.map((u, i) =>
      '<div class="live-line' + (i === lineIdx ? ' active' : '') + (ch.good && ch.good[u] === false ? ' bad' : '') +
      '" data-i="' + i + '" title="' + esc(u) + '">' + '线路' + (i + 1) + (ch.good && ch.good[u] === false ? ' ✕' : '') + '</div>').join('');
    $$('.live-line', linesBox).forEach((el) => el.onclick = (e) => { e.stopPropagation(); livePlayChannel(ch, +el.dataset.i); });
  }
  const rawUrl = ch.urls[lineIdx];
  if (!rawUrl) { liveShowMsg('该频道无可用线路'); return; }
  // v1.12：直播优先内嵌到壳内播放区（mpv --wid 挂进透明承载窗口），不再弹出独立窗口。
  // 选用户设定的播放器；若设定值无效（如旧存档的 builtin）则回退到本机可用播放器。
  const pick = pickLivePlayer();
  if (!pick) {
    liveShowMsg('未检测到外部播放器。请把 mpv.exe 放到 D:\\MediaShellPlayers\\mpv.exe 后重启应用');
    return;
  }
  liveShowMsg('正在用 ' + pick + ' 打开：' + ch.name + '（线路' + (lineIdx + 1) + '）…');

  // 采集播放区屏幕坐标（相对主窗口客户区），供主进程定位承载窗口
  const rect = liveStageRect();

  // 先试内嵌；不支持内嵌的播放器（VLC/PotPlayer）或失败时回退到独立窗口
  const doEmbed = MS.liveEmbed ? MS.liveEmbed(pick, rawUrl, liveState.decoder, rect) : Promise.resolve({ error: 'no-api' });
  doEmbed.then((r) => {
    if (r && r.embedded) {
      liveState.embedded = true;
      liveState.playing = true;
      liveState.paused = false;
      liveState.fullscreen = false;
      updateLiveFsButton();
      // v1.22：按钮常驻画面外；overlay 恒为 false，区外工具栏始终显示
      liveSetToolsFallback(!(r && r.overlay));
      const panel = $('.live-external-panel');
      if (panel) panel.classList.add('hidden');
      liveUpdateStateChip(false);
      startEmbedStatePoll();
      liveShowMsg('已在播放区播放：' + ch.name + ' · 线路' + (lineIdx + 1) + '（mpv 硬解内嵌）');
      return;
    }
    // v1.26.1：应用退出中主进程拒绝拉播放器——静默停止，不换线、不回退独立窗口
    if (r && r.error === 'quitting') return;
    // v1.24：内嵌启动失败先自动换线，别急着退到独立窗口（失败线路独立窗口也多半打不开）
    if (liveState.autoSwitch && tried.size < ch.urls.length) {
      liveAutoNextLine(ch, lineIdx, tried, '内嵌启动失败：' + ((r && r.error) || '未知原因'));
      return;
    }
    // 回退：独立窗口播放
    liveState.embedded = false;
    const panel = $('.live-external-panel');
    if (panel) panel.classList.remove('hidden');
    MS.playExternal(pick, rawUrl, liveState.decoder).then((r2) => {
      if (r2 && r2.error) liveAutoNextLine(ch, lineIdx, tried, '调用 ' + pick + ' 失败：' + r2.error);
      else liveShowMsg('已用 ' + pick + ' 打开：' + ch.name + ' · 线路' + (lineIdx + 1) + '（独立窗口硬解）');
    });
  }).catch(() => {
    liveState.embedded = false;
    MS.playExternal(pick, rawUrl, liveState.decoder).then((r2) => {
      if (r2 && r2.error) liveAutoNextLine(ch, lineIdx, tried, '调用 ' + pick + ' 失败：' + r2.error);
      else liveShowMsg('已用 ' + pick + ' 打开：' + ch.name + '（独立窗口）');
    });
  });
}

// v1.13：线路启动失败时自动切下一条可用线路（TVBox「video:error → 自动换线」的壳内版本）。
// 标记坏线 → 从缓存/已探结果里挑下一条 good → 递归重试；全部试完才停留在错误提示。
function liveAutoNextLine(ch, badIdx, tried, reason) {
  if (!ch || !ch.urls || !ch.urls.length) return;
  if (!liveState.autoSwitch) {
    liveShowMsg('线路' + (badIdx + 1) + '不可用：' + reason);
    return;
  }
  // v1.24：沿用当前播放会话的已试集合，单向推进，不在坏线之间来回跳
  tried = tried || liveState._autoTried || new Set();
  liveState._autoTried = tried;
  tried.add(badIdx);
  // v1.24：换源冷却窗口，屏蔽旧 mpv 的迟到 end-file 事件与轮询重复判死
  liveState._switchUntil = Date.now() + 3000;
  markLineHealth(ch, ch.urls[badIdx], false);
  // 优先未试过且缓存认为可用的线路，其次任意未试过的线路
  const order = ch.urls.map((u, i) => i).filter((i) => !tried.has(i));
  order.sort((a, b) => {
    const ga = ch.good && ch.good[ch.urls[a]] ? 1 : 0;
    const gb = ch.good && ch.good[ch.urls[b]] ? 1 : 0;
    return gb - ga;
  });
  if (!order.length) {
    // v1.26：全部线路都试过仍失败 → 自动轮转重试（指数退避 4s→8s→16s→30s 封顶），
    // 不再像旧版那样停住不管；手动切台/点线路或出画面成功会清零轮次。
    if (liveState._retryTimer) return;   // 已有待执行的轮转，防重复排程
    liveState._autoRound = (liveState._autoRound || 0) + 1;
    const waitMs = Math.min(LIVE_RETRY_MAX_MS, LIVE_RETRY_BASE_MS * Math.pow(2, liveState._autoRound - 1));
    liveShowMsg('全部 ' + ch.urls.length + ' 条线路均无法播放（' + reason + '），' +
      Math.round(waitMs / 1000) + 's 后自动重试（第 ' + liveState._autoRound + ' 轮）…');
    liveState._switchUntil = Date.now() + waitMs + 3000;
    const tok = liveState._playToken;
    liveState._retryTimer = setTimeout(() => {
      liveState._retryTimer = null;
      if (tok !== liveState._playToken) return;       // 期间用户切台/点线路，放弃
      if (!liveState.autoSwitch) return;
      if (liveState.current !== ch) return;
      livePlayChannel(ch, 0, new Set());
    }, waitMs);
    return;
  }
  const next = order[0];
  liveShowMsg('线路' + (badIdx + 1) + '不可用，自动切到线路' + (next + 1) + '…');
  setTimeout(() => livePlayChannel(ch, next, tried), 300);
}

// 采集直播播放区在屏幕上的位置与尺寸（相对主窗口客户区左上角）
function liveStageRect() {
  const screen = $('#liveScreen');
  const fallback = { relX: 0, relY: 0, width: 640, height: 360 };
  if (!screen) return fallback;
  try {
    const r = screen.getBoundingClientRect();
    return {
      relX: r.left,
      relY: r.top,
      width: Math.max(64, Math.round(r.width)),
      height: Math.max(64, Math.round(r.height)),
    };
  } catch (e) { return fallback; }
}

// 播放区几何变化时同步给主进程（承载窗口跟随）
function reportLiveStageRect() {
  if (!MS.liveEmbedRect) return;
  const screen = $('#liveScreen');
  if (!screen || !screen.offsetParent) return;   // 不在直播页就别报
  try { MS.liveEmbedRect(liveStageRect()); } catch (e) {}
}

// ---------- favorite / history ----------
function renderStore(kind) {
  const arr = kind === 'favorite' ? state.favorites : state.history;
  const c = $('#content');
  const isFav = kind === 'favorite';
  c.innerHTML = '<div class="section-title">' + (isFav ? '我的收藏' : '观看历史') + ' <small>' + arr.length + ' 条</small></div>' +
    (arr.length ? '<div class="row-list">' + arr.map((x, i) => {
      const live = x.type === 'live';
      const badge = live ? '<span class="badge live">直播</span>' : '<span class="badge">点播</span>';
      const time = x.at ? ' · ' + new Date(x.at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
      const prog = (!live && x.pos) ? ' · 已看到 ' + fmtTime(x.pos) : '';
      const ep = x.ep ? ' · 第 ' + esc(String(x.ep)) + ' 集' : '';
      return '<div class="row-item" data-i="' + i + '">' +
        '<div class="rthumb"' + (x.pic && /^https?:/i.test(x.pic) ? ' style="background-image:url(' + esc(x.pic) + ')"' : '') + '></div>' +
        '<div class="rinfo"><b>' + esc(x.name) + '</b><span>' + esc(x.site || '') + badge + esc(time) + esc(prog) + esc(ep) + '</span></div>' +
        '<button class="del" data-del="' + i + '">✕</button></div>';
    }).join('') + '</div>'
      : '<div class="empty">' + (isFav ? '还没有收藏，播放时可加入收藏' : '还没有观看记录') + '</div>');

  // 点播记录：点击可重新打开详情并续播（影视仓习惯）
  $$('.row-item', c).forEach((row) => {
    const item = arr[+row.dataset.i];
    if (!item || item.type === 'live') return;
    row.onclick = () => {
      const site = state.sites.find((s) => s.name === item.site || s.key === item.siteKey);
      if (!site) { toast('原站点已不在当前订阅中'); return; }
      state.site = site; renderSites();
      // v1.14：带上上次看到的集名/秒数/线路名，详情加载完自动续播
      state.pendingResume = item.pos > 0 ? { pos: item.pos, ep: item.ep, src: item.src } : null;
      openDetail(site, item.id, item.name);
    };
  });

  $$('.del', c).forEach((b) => b.onclick = (ev) => {
    ev.stopPropagation(); const i = +b.dataset.del; arr.splice(i, 1);
    if (isFav) { state.favorites = arr; saveLS('ms_favorites', arr); } else { state.history = arr; saveLS('ms_history', arr); }
    renderStore(kind);
  });
}
function addHistory(item) {
  item.at = Date.now();
  state.history = state.history.filter((x) => !(x.id === item.id && x.site === item.site));
  state.history.unshift(item); state.history = state.history.slice(0, 60);
  saveLS('ms_history', state.history);
}

// 播放进度写入历史（v1.14：同时记线路名 src，供「真·续播」定位回同一线路/集/秒）
function updateHistoryProgress(title, pos, epName) {
  const key = state.currentPlay && state.currentPlay.title;
  if (!key) return;
  const h = state.history.find((x) => x.name === key);
  if (!h) return;
  h.pos = pos;
  if (epName) h.ep = epName;
  // 线路名由 openPlayer 从 meta.site 之外的 srcName 带进来（详情 tab 名）
  const srcName = state.currentPlay && state.currentPlay.srcName;
  if (srcName) h.src = srcName;
  h.at = Date.now();
  saveLS('ms_history', state.history);
}

// ---------- v1.23：追剧更新提醒 ----------
// 借鉴影视仓：启动 45s 后首轮、6h 一轮、1 部并发、35s 超时、离开首页即停。
// 桌面壳常驻首页时后台检查；单次请求串行，避免连打采集站触发限流。
const FOLLOW = {
  KEY: 'ms_follow',
  DELAY_MS: 45 * 1000,
  INTERVAL_MS: 6 * 3600 * 1000,
  TIMEOUT_MS: 35 * 1000,
  GAP_MS: 1500,
  MAX: 80,
};
let followTimer = 0;
let followRunning = false;
let followQueue = [];
let followLastRound = 0;
let followManualResolve = null;

function followKey(item) {
  return String((item && item.siteKey) || '') + '|' + String((item && item.id) || '');
}
function followSave(list) {
  if (list) state.follow = list;
  saveLS(FOLLOW.KEY, state.follow || []);
  followBadge();
}
function followBadge() {
  const b = $('#followBadge');
  if (!b) return;
  const n = (state.follow || []).filter((x) => x.hasUpdate).length;
  b.textContent = String(n);
  b.classList.toggle('hidden', !n);
}
function followEpInfo(v) {
  let best = { count: 0, last: '' };
  const blocks = String((v && v.vod_play_url) || '').split('$$$');
  for (const blk of blocks) {
    const eps = blk.split('#').map((s) => s.split('$')[0].trim()).filter(Boolean);
    if (eps.length > best.count) best = { count: eps.length, last: eps[eps.length - 1] };
  }
  return best;
}
function followHas(item) {
  return (state.follow || []).some((x) => followKey(x) === followKey(item));
}
function followToggle(v, site) {
  const item = {
    id: String((v && (v.vod_id != null ? v.vod_id : v.id)) || ''),
    name: String((v && v.vod_name) || ''),
    siteKey: site.key,
    site: site.name,
    pic: (v && v.vod_pic) || '',
  };
  if (!item.id) return false;
  const arr = state.follow || [];
  const idx = arr.findIndex((x) => followKey(x) === followKey(item));
  if (idx >= 0) {
    arr.splice(idx, 1);
    followSave();
    toast('已取消追剧');
    return false;
  }
  const ep = followEpInfo(v);
  item.epCount = ep.count;
  item.epLast = ep.last;
  item.checkedAt = Date.now();
  item.updatedAt = 0;
  item.hasUpdate = false;
  arr.unshift(item);
  state.follow = arr.slice(0, FOLLOW.MAX);
  followSave();
  toast('已加入追剧，有更新会提醒你');
  return true;
}
function followMarkRead(id) {
  const it = (state.follow || []).find((x) => String(x.id) === String(id));
  if (it && it.hasUpdate) { it.hasUpdate = false; followSave(); }
}
function followMarkAllRead() {
  let changed = false;
  (state.follow || []).forEach((x) => { if (x.hasUpdate) { x.hasUpdate = false; changed = true; } });
  if (changed) followSave();
  if (state.view === 'follow') renderFollow();
}
function followNotify(title, body) {
  toast(title + '：' + body);
  if (MS.notify) Promise.resolve(MS.notify({ title, body })).catch(() => {});
}
function followActive() {
  return state.view === 'home' && state.settings.followNotify !== false && !state.shellMode;
}
function followSchedule(delay) {
  clearTimeout(followTimer); followTimer = 0;
  if (!followActive() || !(state.follow || []).length) return;
  const wait = delay != null ? delay : Math.max(0, FOLLOW.INTERVAL_MS - (Date.now() - followLastRound));
  followTimer = setTimeout(() => {
    followTimer = 0;
    if (!followActive() || !(state.follow || []).length) return;
    followQueue = state.follow.slice();
    followStep(false);
  }, wait);
}
function followOnViewChange() {
  if (followActive()) {
    if (!followTimer && !followRunning) followSchedule();
  } else {
    // 离开首页即停；正在进行的单次检查自然结束，不再排下一部
    clearTimeout(followTimer); followTimer = 0;
  }
}
async function followStep(manual) {
  if (followRunning) return;
  if (!manual && !followActive()) { followTimer = 0; return; }
  if (!followQueue.length) {
    if (!manual) followLastRound = Date.now();
    if (followManualResolve) { const r = followManualResolve; followManualResolve = null; r(followQueue._checked || 0); }
    return;
  }
  followRunning = true;
  const item = followQueue.shift();
  try {
    const site = (state.sites || []).find((s) => s.key === item.siteKey);
    if (site) {
      const v = await fetchDetail(site, item.id, FOLLOW.TIMEOUT_MS, true);
      if (v) {
        const ep = followEpInfo(v);
        const old = Number(item.epCount || 0);
        if (ep.count > old) {
          const delta = ep.count - old;
          item.epCount = ep.count;
          item.epLast = ep.last;
          item.hasUpdate = true;
          item.updatedAt = Date.now();
          followSave();
          followNotify('追剧有更新', item.name + ' 更新 ' + delta + ' 集（' + (ep.last || '共 ' + ep.count + ' 集') + '）');
        } else {
          item.epCount = Math.max(old, ep.count);
          item.epLast = ep.last || item.epLast;
        }
        item.checkedAt = Date.now();
        followSave();
      }
    }
  } catch (e) {} finally { followRunning = false; }
  followQueue._checked = (followQueue._checked || 0) + 1;
  if (followQueue.length) {
    if (!manual && !followActive()) { followTimer = 0; followLastRound = Date.now(); return; }
    followTimer = setTimeout(() => { followTimer = 0; followStep(manual); }, FOLLOW.GAP_MS);
  } else {
    followTimer = 0;
    if (!manual) followLastRound = Date.now();
    if (followManualResolve) { const r = followManualResolve; followManualResolve = null; r(followQueue._checked || 0); }
  }
}
function followCheckNow() {
  if (followRunning) return Promise.resolve(0);
  followQueue = (state.follow || []).slice();
  followQueue._checked = 0;
  return new Promise((resolve) => { followManualResolve = resolve; followStep(true); });
}
function renderFollow() {
  const arr = state.follow || [];
  const c = $('#content');
  if (!c) return;
  const updated = arr.filter((x) => x.hasUpdate).length;
  c.innerHTML = '<div class="section-title">我的追剧 <small>' + arr.length + ' 部' + (updated ? ' · ' + updated + ' 部有更新' : '') + '</small></div>' +
    (updated ? '<div class="follow-bar">有 ' + updated + ' 部追剧更新了 <button id="btnFollowRead" class="ghost-btn">全部标为已读</button></div>' : '') +
    (arr.length ? '<div class="row-list">' + arr.map((x, i) => {
      const ep = x.epLast ? ' · 更新至 ' + esc(x.epLast) : (x.epCount ? ' · 共 ' + x.epCount + ' 集' : '');
      const t = x.checkedAt ? ' · ' + new Date(x.checkedAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) + ' 检查' : '';
      return '<div class="row-item" data-i="' + i + '">' +
        '<div class="rthumb"' + (x.pic && /^https?:/i.test(x.pic) ? ' style="background-image:url(' + esc(x.pic) + ')"' : '') + '></div>' +
        '<div class="rinfo"><b>' + esc(x.name) + (x.hasUpdate ? '<span class="follow-new">有更新</span>' : '') + '</b>' +
        '<span>' + esc(x.site || '') + esc(ep) + esc(t) + '</span></div>' +
        '<button class="del" data-del="' + i + '">✕</button></div>';
    }).join('') + '</div>'
      : '<div class="empty">还没有追剧，在影片详情页点「＋ 追剧」加入，有新集数时会提醒你</div>');
  const read = $('#btnFollowRead');
  if (read) read.onclick = followMarkAllRead;
  $$('.row-item', c).forEach((row) => {
    const item = arr[+row.dataset.i];
    if (!item) return;
    row.onclick = () => {
      const site = state.sites.find((s) => s.key === item.siteKey || s.name === item.site);
      if (!site) { toast('原站点已不在当前订阅中'); return; }
      state.site = site; renderSites();
      if (item.hasUpdate) followMarkRead(item.id);
      openDetail(site, item.id, item.name);
    };
  });
  $$('.del', c).forEach((b) => b.onclick = (ev) => {
    ev.stopPropagation();
    const item = arr[+b.dataset.del];
    if (item) followToggle({ vod_id: item.id, vod_name: item.name }, { key: item.siteKey, name: item.site });
    renderFollow();
  });
}

// ---------- events ----------
$$('.tab').forEach((b) => b.onclick = () => setView(b.dataset.view));
$('#quickSearch').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { const kw = e.target.value.trim(); if (kw) doSearch(kw); }
});

// ---- 主题切换 ----
$('#btnTheme').onclick = () => {
  const next = (state.settings.theme === 'light') ? 'dark' : 'light';
  applyTheme(next);
  saveSettings({ theme: next });
  toast(next === 'light' ? '已切换到浅色主题' : '已切换到深色主题');
};

// ---- 设置面板 ----
function openSettings() {
  const s = state.settings || {};
  $('#segTheme').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.theme === (s.theme || 'dark')));
  $('#swDanmaku').checked = !!s.danmaku;
  $('#rgDanmakuOpacity').value = s.danmakuOpacity != null ? Math.round(s.danmakuOpacity * 100) : 85;
  $('#vlDanmakuOpacity').textContent = Math.round((s.danmakuOpacity != null ? s.danmakuOpacity : 0.85) * 100) + '%';
  $('#rgDanmakuFont').value = s.danmakuFontSize || 22;
  $('#vlDanmakuFont').textContent = (s.danmakuFontSize || 22) + 'px';
  $('#rgDanmakuArea').value = Math.round((s.danmakuArea != null ? s.danmakuArea : 0.5) * 100);
  $('#vlDanmakuArea').textContent = Math.round((s.danmakuArea != null ? s.danmakuArea : 0.5) * 100) + '%';
  $('#rgDanmakuSpeed').value = s.danmakuSpeed || 8;
  $('#vlDanmakuSpeed').textContent = String(s.danmakuSpeed || 8);
  // v1.16：片头/片尾设置（默认 90 / 120）
  const inIntro = $('#inSkipIntro'), inOutro = $('#inSkipOutro');
  if (inIntro) inIntro.value = s.skipIntro != null ? s.skipIntro : 90;
  if (inOutro) inOutro.value = s.skipOutro != null ? s.skipOutro : 120;
  // v1.19：片尾自适应默认开；老配置没有这个字段时也当作开
  const swAuto = $('#swOutroAuto');
  if (swAuto) swAuto.checked = s.skipOutroAuto !== false;
  // v1.23：追剧后台提醒开关（默认开）
  const swFollow = $('#swFollowNotify');
  if (swFollow) swFollow.checked = s.followNotify !== false;
  const fm = $('#followCheckMsg'); if (fm) fm.textContent = '';
  $('#settingsMsg').textContent = '';
  $('#settingsDialog').classList.remove('hidden');
  MS.storeInfo().then((i) => { if (i && i.dir) $('#setPath').textContent = i.dir; }).catch(() => {});
}
$('#btnSettings').onclick = openSettings;
// v1.20：跳过设置面板（按本片设定）
{
  const b = $('#btnSkipCfg');
  if (b) b.onclick = openSkipCfg;
  const c1 = $('#skipCfgClose'); if (c1) c1.onclick = () => { const d = $('#skipCfgDialog'); if (d) d.classList.add('hidden'); };
  const c2 = $('#skipCfgApply'); if (c2) c2.onclick = applySkipCfg;
  const c3 = $('#skipCfgReset'); if (c3) c3.onclick = resetSkipCfg;
}
$('#btnSettingsCancel').onclick = () => $('#settingsDialog').classList.add('hidden');
$('#segTheme').querySelectorAll('button').forEach((b) => b.onclick = () => {
  $('#segTheme').querySelectorAll('button').forEach((x) => x.classList.remove('on'));
  b.classList.add('on');
});
const bindRange = (id, valId, fmt, scale) => {
  const el = $(id); if (!el) return;
  el.oninput = () => { $(valId).textContent = fmt(el.value, scale); };
};
bindRange('#rgDanmakuOpacity', '#vlDanmakuOpacity', (v) => v + '%');
bindRange('#rgDanmakuFont', '#vlDanmakuFont', (v) => v + 'px');
bindRange('#rgDanmakuArea', '#vlDanmakuArea', (v) => v + '%');
bindRange('#rgDanmakuSpeed', '#vlDanmakuSpeed', (v) => v);

$('#btnSettingsOk').onclick = async () => {
  const theme = ($('#segTheme').querySelector('button.on') || {}).dataset
    ? $('#segTheme').querySelector('button.on').dataset.theme : 'dark';
  const patch = {
    theme: theme,
    danmaku: $('#swDanmaku').checked,
    danmakuOpacity: parseInt($('#rgDanmakuOpacity').value, 10) / 100,
    danmakuFontSize: parseInt($('#rgDanmakuFont').value, 10),
    danmakuArea: parseInt($('#rgDanmakuArea').value, 10) / 100,
    danmakuSpeed: parseInt($('#rgDanmakuSpeed').value, 10),
    // v1.16：片头/片尾秒数，钳制到 0~600
    skipIntro: Math.min(600, Math.max(0, parseInt($('#inSkipIntro').value, 10) || 0)),
    skipOutro: Math.min(600, Math.max(0, parseInt($('#inSkipOutro').value, 10) || 0)),
    // v1.19：短剧自动缩短片尾跳过时长，关掉则严格用上面的固定秒数
    skipOutroAuto: !$('#swOutroAuto') || !!$('#swOutroAuto').checked,
    // v1.23：追剧后台更新提醒（默认开）
    followNotify: !$('#swFollowNotify') || !!$('#swFollowNotify').checked,
  };
  applyTheme(patch.theme);
  await saveSettings(patch);
  followOnViewChange();
  $('#settingsDialog').classList.add('hidden');
  toast('设置已保存');
};
$('#btnFollowCheck').onclick = async () => {
  const msg = $('#followCheckMsg');
  if (msg) msg.textContent = '检查中…';
  const n = await followCheckNow();
  if (msg) msg.textContent = '已检查 ' + n + ' 部' + (n ? '，有更新的会在追剧页标红' : '，暂无追剧');
};

// ---- 导出 / 导入备份 ----
$('#btnExport').onclick = async () => {
  try {
    const r = await MS.exportBackup(null);
    if (r && r.canceled) return;
    if (r && r.error) { $('#settingsMsg').textContent = '导出失败：' + r.error; return; }
    toast('已导出备份：' + (r && r.file ? r.file : ''));
  } catch (e) { $('#settingsMsg').textContent = '导出失败：' + e.message; }
};
$('#btnImportCfg').onclick = () => importBackupFile();

async function importBackupFile() {
  try {
    const r = await MS.importBackup();
    if (r && r.canceled) return;
    if (r && r.error) { toast('导入失败：' + r.error); return; }
    // 恢复设置并重载订阅
    state.settings = await MS.getSettings();
    applyTheme(state.settings.theme);
    state.site = null; state.typeMap = {}; state.catList = {}; state.catCache = {}; state._catTid = {}; homeCache = {};
    liveCache = null; liveState.channels = []; liveState.cats = []; liveState.current = null;
    await loadConfig();
    $('#settingsDialog').classList.add('hidden');
    toast('配置已导入');
  } catch (e) { toast('导入失败：' + (e && e.message || e)); }
}

// ---- 重置（弹框确认，选否则不做任何操作）----
$('#btnReset').onclick = () => {
  $('#settingsDialog').classList.add('hidden');
  $('#resetDialog').classList.remove('hidden');
};
$('#btnResetNo').onclick = () => { $('#resetDialog').classList.add('hidden'); };
$('#btnResetYes').onclick = async () => {
  $('#resetDialog').classList.add('hidden');
  try {
    await MS.resetUserData();
    // 清空本地缓存并回到空壳状态
    ['ms_favorites', 'ms_history', 'ms_last_site', 'ms_danmaku_sources', 'ms_live_collapsed', 'ms_follow'].forEach((k) => {
      try { localStorage.removeItem(k); } catch (e) {}
    });
    clearTimeout(followTimer); followTimer = 0; followQueue = [];
    state.favorites = []; state.history = []; state.follow = []; state.site = null;
    followBadge();
    state.typeMap = {}; state.catList = {}; state.catCache = {}; state._catTid = {}; homeCache = {};
    liveCache = null; liveState.channels = []; liveState.cats = []; liveState.current = null;
    state.settings = await MS.getSettings();
    applyTheme(state.settings.theme);
    state.shellMode = true;
    renderShell();
    setView('home');
    toast('已清除全部配置，恢复到初始状态');
  } catch (e) { toast('重置失败：' + (e && e.message || e)); }
};

// ---- 采集站 ----
$('#btnReload').onclick = async () => {
  if (state.shellMode) { toast('尚未导入订阅'); return; }
  state.typeMap = {}; state.catList = {}; state.catCache = {}; state._catTid = {}; homeCache = {};
  await loadConfig();
  liveCache = null; liveState.channels = []; liveState.cats = []; liveState.current = null;
  if (state.view === 'live') renderLive();
  toast('配置与分类已重新加载');
};
const bas = $('#btnAutoSite');
if (bas) bas.onclick = async () => {
  if (state.shellMode) { toast('尚未导入订阅'); return; }
  bas.disabled = true; bas.textContent = '检测中…';
  try { await autoPickSite(); }
  finally { bas.disabled = false; bas.textContent = '⚡ 自动选站'; }
};
const bsl = $('#btnSwitchLine');
if (bsl) bsl.onclick = () => {
  if (state.shellMode) { toast('尚未导入订阅'); return; }
  switchLine();
};
const bsl2 = $('#btnSwitchLineSet');
if (bsl2) bsl2.onclick = () => {
  $('#settingsDialog').classList.add('hidden');
  setTimeout(() => { if (!state.shellMode) switchLine(); else toast('尚未导入订阅'); }, 120);
};

// ---- 影视仓多级索引展开 ----
// 影视仓配置有三种形态，导入时统一展开成含 sites 的扁平配置：
//   1) 站点配置: { sites:[...], lives:[...] }         —— 直接用
//   2) 多仓索引: { storeHouse:[{sourceUrl}, ...] }    —— 逐个尝试，取第一个可达仓库
//   3) 多线路:   { urls:[{url,name}, ...] }           —— 并发探测，取最快可用线路
// 影视仓 App 是逐级让用户选，壳这里自动选最快的一条线路（站点数可控，不会几百站拖垮启动测速）。
// 展开只在导入时执行一次，结果持久化；启动 loadConfig 直接读缓存，不再展开。
const EXPAND_UA = { 'User-Agent': 'okhttp/3.15' };
async function fetchJsonCfg(u, timeout) {
  const r = await MS.httpGet(u, EXPAND_UA, timeout || 12000);
  if (r.error || !r.body) return null;
  try { return JSON.parse(r.body); } catch (e) { return null; }
}
// 选线质量标准：sites 数量为主（空壳垂直线路只有 1 站），直播源有效为辅，速度只作最后参考。
// 实测教训：曾纯按响应速度排序，结果 sites=1 的短剧/课堂/赛事空壳线路（体积小、CDN 命中快，
// ~180ms）总比主线路（~280ms）快而被选中 —— 表现为站点几乎为空、直播源指向失效的
// PlatformLive.txt / 旧 TXT，用户看到「多仓解析混乱 + 直播无法播放」。
function compareLineQuality(a, b) {
  if (b.sites !== a.sites) return b.sites - a.sites;
  if (b.goodLives !== a.goodLives) return b.goodLives - a.goodLives;
  return a.ms - b.ms;
}
// 并发探测一组候选（storeHouse / urls 通用），返回每个候选的元数据 + 配置体。
// ok=命中含 sites 的末级；next=指向下一级索引（storeHouse/urls）；两者都不是=无效线路。
async function probeCandidates(items) {
  return await Promise.all((items || []).map(async (item) => {
    const u = item && (item.url || item.sourceUrl);
    const entry = {
      name: (item && item.name) || '', url: u || '', cfg: null,
      ms: 0, sites: 0, goodLives: 0, livesTotal: 0, next: '', ok: false,
    };
    if (!u || !/^https?:\/\//i.test(u)) return entry;
    const t0 = Date.now();
    const c = await fetchJsonCfg(u, 12000);
    entry.ms = Date.now() - t0;
    if (!c) return entry;
    entry.cfg = c;
    if (Array.isArray(c.sites) && c.sites.length) {
      entry.ok = true;
      entry.sites = c.sites.length;
      const lives = Array.isArray(c.lives) ? c.lives : [];
      entry.livesTotal = lives.length;
      // 有效直播源：url 指向 m3u8/m3u/txt 且不是已知失效的 PlatformLive
      entry.goodLives = lives.filter((l) => {
        const lu = l && l.url;
        return lu && /\.(m3u8?|txt)(\?|$)/i.test(lu) && !/PlatformLive/i.test(lu);
      }).length;
    } else if (Array.isArray(c.storeHouse) && c.storeHouse.length) entry.next = 'storeHouse';
    else if (Array.isArray(c.urls) && c.urls.length) entry.next = 'urls';
    return entry;
  }));
}
async function pickBestLine(urls) {
  const ok = (await probeCandidates(urls)).filter((x) => x.ok);
  if (!ok.length) throw new Error('所有线路均不可用（配置可能已失效）');
  ok.sort(compareLineQuality);
  return ok[0].cfg;
}

// 影视仓式「自己选线路」：逐级展开，遇到 storeHouse / urls 就回调 choose 让用户挑。
// choose({kind, candidates}) -> 索引 | 'auto'(自动选质量最好) | null(取消)
// 返回 { cfg, trail }；trail 记录每级选择，供持久化与「切换线路」复用。
async function expandInteractive(url, rootCfg, choose) {
  let cur = rootCfg;
  const visited = Object.create(null);
  if (url) visited[url] = 1;
  const trail = [];
  for (let depth = 0; depth < 6; depth++) {
    if (!cur || typeof cur !== 'object') break;
    if (Array.isArray(cur.sites) && cur.sites.length) return { cfg: cur, trail };
    let items = null; let kind = '';
    if (Array.isArray(cur.storeHouse) && cur.storeHouse.length) { items = cur.storeHouse; kind = 'storeHouse'; }
    else if (Array.isArray(cur.urls) && cur.urls.length) { items = cur.urls; kind = 'urls'; }
    else break;
    const cands = await probeCandidates(items.map((i) => {
      const iu = i && (i.url || i.sourceUrl);
      return iu && visited[iu] ? Object.assign({}, i, { _visited: true }) : i;
    }));
    const pick = await choose({ kind: kind, candidates: cands });
    if (pick == null) throw new Error('已取消选线');
    let chosen;
    if (pick === 'auto') {
      const avail = cands.filter((c) => !c._visited && (c.ok || c.next));
      // 优先末级站点配置（按质量排序）；全是中间索引时取第一条继续往下展开
      const leaves = avail.filter((c) => c.ok).sort(compareLineQuality);
      const pool = leaves.length ? leaves : avail.filter((c) => c.next);
      if (!pool.length) throw new Error('没有可用的线路');
      chosen = pool[0];
    } else {
      chosen = cands[pick];
      if (!chosen || !chosen.url) throw new Error('无效的选择');
      if (!chosen.ok && !chosen.next) throw new Error('该线路不可用');
    }
    visited[chosen.url] = 1;
    trail.push({ kind: kind, url: chosen.url, name: chosen.name });
    if (!chosen.cfg) throw new Error('线路无有效内容');
    cur = chosen.cfg;
  }
  if (cur && Array.isArray(cur.sites) && cur.sites.length) return { cfg: cur, trail: trail };
  throw new Error('无法从该配置展开出站点（sites）');
}

// ---- 线路选择弹窗 ----
function shortHost(u) {
  try {
    const x = new URL(u);
    return x.hostname.replace(/^www\./, '') + (x.pathname && x.pathname !== '/' ? x.pathname.slice(0, 22) : '');
  } catch (e) { return String(u || '').slice(0, 34); }
}
// 返回 Promise：用户点某行=该行索引，点「自动选最优」='auto'，点取消=null
function showLineDialog(kind, candidates, currentUrl) {
  return new Promise((resolve) => {
    const dlg = $('#lineDialog');
    const list = $('#lineList');
    $('#lineDialogTitle').textContent = kind === 'storeHouse' ? '选择仓库' : '选择线路';
    $('#lineDialogTip').textContent = kind === 'storeHouse'
      ? '检测到多个仓库，请选择要使用的仓库：'
      : '检测到多条线路，选站点多、直播源全的通常更完整：';
    list.innerHTML = '';
    const bestSites = Math.max.apply(null, [0].concat(candidates.map((c) => c.sites || 0)));
    const order = candidates.map((c, i) => ({ c: c, i: i })).sort((a, b) => {
      if (a.c.ok !== b.c.ok) return a.c.ok ? -1 : 1;
      if (!!a.c.next !== !!b.c.next) return a.c.next ? -1 : 1;
      if (a.c.ok && b.c.ok) return compareLineQuality(a.c, b.c);
      return a.i - b.i;
    });
    const cleanup = () => {
      dlg.classList.add('hidden');
      $('#btnLineAuto').onclick = null;
      $('#btnLineCancel').onclick = null;
    };
    order.forEach((o) => {
      const c = o.c; const i = o.i;
      let badge = '失效'; let cls = 'bad';
      if (c._visited) { badge = '已访问'; }
      else if (currentUrl && c.url === currentUrl) { badge = '当前'; cls = 'cur'; }
      else if (c.ok && c.sites === bestSites && bestSites > 0) { badge = '推荐'; cls = 'best'; }
      else if (c.ok) { badge = '可用'; cls = 'ok'; }
      else if (c.next) { badge = '下级索引'; cls = 'next'; }
      const row = document.createElement('div');
      row.className = 'line-row' + (c.ok || c.next ? '' : ' disabled');
      row.innerHTML =
        '<div class="line-row-main"><span class="line-name">' + esc(c.name || shortHost(c.url)) + '</span>' +
        '<span class="line-badge ' + cls + '">' + badge + '</span></div>' +
        '<div class="line-row-sub"><span>站点 ' + (c.sites || 0) + '</span>' +
        '<span>直播源 ' + (c.goodLives || 0) + (c.livesTotal ? '/' + c.livesTotal : '') + '</span>' +
        '<span>' + (c.ms || 0) + 'ms</span>' +
        '<span class="line-url" title="' + esc(c.url) + '">' + esc(shortHost(c.url)) + '</span></div>';
      row.onclick = () => { cleanup(); resolve(i); };
      list.appendChild(row);
    });
    $('#btnLineAuto').onclick = () => { cleanup(); resolve('auto'); };
    $('#btnLineCancel').onclick = () => { cleanup(); resolve(null); };
    dlg.classList.remove('hidden');
  });
}
// 供「切换线路」复用：重新拉取原始订阅地址，弹窗让用户另选一条
async function switchLine() {
  const url = state.settings.subscriptionUrl;
  if (!url) { toast('当前订阅未记录源地址，请重新导入一次订阅'); return; }
  try {
    const r = await MS.httpGet(url, { 'User-Agent': 'okhttp/3.15' }, 25000);
    // v1.17：四态判定——网络失败/空响应时保留上次成功配置，明确拒绝时区分提示
    const kind0 = classifyCfgRefresh(r, state.config);
    if (kind0 === 'UNREACHABLE') { toast('订阅地址暂时连不上，已保留当前配置'); return; }
    if (kind0 === 'REFUSED') { toast('订阅地址未返回有效配置，已保留当前配置'); return; }
    const root = JSON.parse(r.body);
    const trail = state.settings.lineTrail || [];
    const curUrl = trail.length ? trail[trail.length - 1].url : '';
    let cfg; let newTrail = [];
    if (!Array.isArray(root.sites) && (Array.isArray(root.storeHouse) || Array.isArray(root.urls))) {
      const res = await expandInteractive(url, root, (d) => showLineDialog(d.kind, d.candidates, curUrl));
      cfg = res.cfg; newTrail = res.trail;
    } else { cfg = root; }
    if (!Array.isArray(cfg.sites) || !cfg.sites.length) throw new Error('配置中没有 sites');
    await MS.saveSubscription(cfg);
    await saveSettings({ lineTrail: newTrail });
    saveCfgMeta(cfg, url);
    state.site = null; state.typeMap = {}; state.catList = {}; state.catCache = {}; state._catTid = {}; homeCache = {};
    liveCache = null; liveState.channels = []; liveState.cats = []; liveState.current = null;
    await loadConfig();
    setView('home');
    toast('线路已切换：' + cfg.sites.length + ' 个站点');
  } catch (e) {
    if (e && e.message === '已取消选线') return;
    toast('切换失败：' + (e && e.message || e));
  }
}
async function expandSubscription(url, rootCfg) {
  let cur = rootCfg;
  const visited = Object.create(null);
  if (url) visited[url] = 1;
  for (let depth = 0; depth < 5; depth++) {
    if (!cur || typeof cur !== 'object') break;
    if (Array.isArray(cur.sites) && cur.sites.length) return cur; // 末级站点配置
    if (Array.isArray(cur.storeHouse) && cur.storeHouse.length) {
      let advanced = false;
      for (const h of cur.storeHouse) {
        const u = h && (h.sourceUrl || h.url);
        if (!u || visited[u] || !/^https?:\/\//i.test(u)) continue;
        visited[u] = 1;
        const c = await fetchJsonCfg(u, 15000);
        if (c) { cur = c; advanced = true; break; }
      }
      if (!advanced) break;
      continue;
    }
    if (Array.isArray(cur.urls) && cur.urls.length) {
      cur = await pickBestLine(cur.urls);
      continue;
    }
    break; // 既无 sites 也无下一级索引
  }
  if (cur && Array.isArray(cur.sites) && cur.sites.length) return cur;
  throw new Error('无法从该配置展开出站点（sites）');
}

// ---- 导入订阅 ----
$('#btnImport').onclick = () => $('#importDialog').classList.remove('hidden');
$('#btnImportCancel').onclick = () => $('#importDialog').classList.add('hidden');
$('#btnImportOk').onclick = async () => {
  const url = $('#importUrl').value.trim(); const msg = $('#importMsg');
  if (!/^https?:\/\//i.test(url)) { msg.textContent = '请输入有效的 http(s) 地址'; return; }
  msg.textContent = '正在拉取配置…';
  try {
    const r = await MS.httpGet(url, { 'User-Agent': 'okhttp/3.15' }, 25000);
    if (r.error || !r.body) throw new Error(r.error || '空响应');
    let root;
    try { root = JSON.parse(r.body); } catch (e) { throw new Error('配置不是合法 JSON'); }
    // 影视仓多级索引（storeHouse / urls）：先探测各级候选，弹窗让用户自己选线路
    const isIndex = !Array.isArray(root.sites) && (Array.isArray(root.storeHouse) || Array.isArray(root.urls));
    let cfg; let trail = [];
    if (isIndex) {
      msg.textContent = '检测到多仓/多线路索引，正在探测各线路质量（约 10 秒）…';
      const res = await expandInteractive(url, root, (d) => showLineDialog(d.kind, d.candidates, null));
      cfg = res.cfg; trail = res.trail;
    } else {
      cfg = root;
    }
    if (!Array.isArray(cfg.sites) || !cfg.sites.length) throw new Error('配置中没有 sites');
    // 记住源地址与选线路径，供「切换线路」随时重选
    await saveSettings({ subscriptionUrl: url, lineTrail: trail });
    await MS.saveSubscription(cfg);
    saveCfgMeta(cfg, url);
    // 重置站点选择，让新配置生效
    state.site = null; state.typeMap = {}; state.catList = {}; state.catCache = {}; state._catTid = {}; homeCache = {};
    liveCache = null; liveState.channels = []; liveState.cats = []; liveState.current = null;
    await loadConfig();
    $('#importDialog').classList.add('hidden');
    $('#importUrl').value = '';
    setView('home');
    toast('已导入 ' + cfg.sites.length + ' 个站点');
  } catch (e) { msg.textContent = '导入失败：' + e.message; }
};

// v1.16：启动耗时埋点（仅自检模式输出到 console，主进程会捕获 [boot] 前缀）
const _bootT0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
function bootMs(tag) {
  const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  try { console.log('[boot] T+' + Math.round(now - _bootT0) + 'ms ' + tag); } catch (e) {}
}

(async function init() {
  bootMs('init start');
  try { $('#version').textContent = 'v' + (await MS.appVersion()); } catch (e) {}
  bootMs('appVersion done');

  // 先加载用户设置（主题等），保证首屏就是用户上次的主题
  try {
    state.settings = await MS.getSettings();
    applyTheme(state.settings.theme);
  } catch (e) {
    state.settings = {};
    applyTheme('dark');
  }

  // 设置加载完成后再套用到直播偏好（liveState 在模块期初始化，那时还没有设置）
  if (state.settings.liveTimeout) liveState.timeoutSec = state.settings.liveTimeout;
  if (state.settings.liveDecoder) liveState.decoder = state.settings.liveDecoder;
  if (state.settings.livePlayer) liveState.player = state.settings.livePlayer;

  bootMs('settings done');

  // v1.11：播放器必须在渲染直播页之前检测好。原来放在 ensureLiveData() 末尾，
  // 导致首次进直播页时 UI 已画好但 players 还是空的 → 看不到 mpv/硬解选项。
  try { liveState.players = await MS.detectPlayers(); } catch (e) { liveState.players = {}; }
  bootMs('detectPlayers done');

  bindPlayerControls();

  // 加载订阅：没有就是空壳（首次启动或已重置）
  try {
    await loadConfig();
    document.title = state.shellMode
      ? '影视舱 MediaShell'
      : '影视舱 MediaShell · ' + state.sites.length + '站';
  } catch (e) {
    state.shellMode = true;
    renderShell();
  }
  bootMs('loadConfig done' + (state.shellMode ? ' (shell mode)' : ''));

  // v1.23：启动 45s 后进入追剧更新检查（仅首页常驻时运行，6h 一轮）
  followSchedule(FOLLOW.DELAY_MS);

  if (state.shellMode) {
    state.bootReady = true;
    return;   // 空壳不做任何网络请求
  }

  // 启动后立刻并发测速所有 CMS 站，把最快可用的站设为当前站。
  // 背景：实测默认站光速 api.guangsuapi.com 会 302 跳到博彩域名（已被安全拦截），
  // 虎牙/量子同样失效。不做这步的话用户打开应用先看到 8~25 秒的等待与错误页。
  if (state.settings.autoSite === false) { state.bootReady = true; return; }
  try {
    const list = await probeAllSites();
    console.log('[boot] 站点测速:', list.map((x) => x.site.name + '=' + x.ms + 'ms').join(', '));
    if (list.length) {
      const best = list[0].site;
      // 只有当前站不可用/明显更慢时才切换，避免打断用户正在浏览的内容
      const curUsable = list.find((x) => x.site.key === (state.site && state.site.key));
      console.log('[boot] 当前站=', state.site && state.site.name, '可用=', !!curUsable, '最快=', best.name, list[0].ms + 'ms');
      if (!curUsable || list[0].ms + 600 < curUsable.ms) {
        state.site = best;
        renderSites();
        if (state.view === 'home') renderHome();
        if (!curUsable) toast('已自动选择可用站点：' + best.name + '（' + list[0].ms + 'ms）');
      }
    }
  } catch (e) { console.log('[boot] 自动选站异常:', e && e.message); }
  bootMs('probeAllSites done');
  state.bootReady = true;   // 启动测速完成标记（自检用）
})();

// 自动化自检钩子：供主进程 executeJavaScript 调用（仅自检模式使用）
window.__msSelfTest = {
  state: state,
  liveState: liveState,
  getLiveCache: () => liveCache,
  renderSites: renderSites,
  renderHome: renderHome,
  setView: setView,
  isCMS: isCMS,
  apiBase: apiBase,
  join: join,
  probeAllSites: probeAllSites,
  autoPickSite: autoPickSite,
  renderLiveTree: renderLiveTree,
  liveFlashIcon: liveFlashIcon,
  liveTogglePlay: liveTogglePlay,
  liveToggleFullscreen: liveToggleFullscreen,
  liveTogglePiP: liveTogglePiP,
  // v1.12 内嵌播放：播放区几何采集 / 状态条 / 轮询
  liveStageRect: liveStageRect,
  liveUpdateStateChip: liveUpdateStateChip,
  liveShowMsg: liveShowMsg,
  liveStop: liveStop,
  openDetail: openDetail,
  cmsGet: cmsGet,
  renderShell: renderShell,
  applyTheme: applyTheme,
  saveSettings: saveSettings,
  togglePlay: togglePlay,
  toggleFullscreen: toggleFullscreen,
  togglePiP: togglePiP,
  toggleDanmaku: toggleDanmaku,
  isDanmakuOnFor: isDanmakuOnFor,
  setDanmakuForSource: setDanmakuForSource,
  loadConfig: loadConfig,
  hlsFastConfig: hlsFastConfig,
  isFlvUrl: isFlvUrl,
  pickLivePlayer: pickLivePlayer,
  pickBestLine: pickBestLine,
  probeCandidates: probeCandidates,
  compareLineQuality: compareLineQuality,
  expandInteractive: expandInteractive,
  expandSubscription: expandSubscription,
  parseTVLines: parseTVLines,
  parseM3U: parseM3U,
  // v1.13：ArtPlayer 点播 + 直播健康缓存/自动换线
  makeM3u8Loader: makeM3u8Loader,
  destroyArt: destroyArt,
  healthFresh: healthFresh,
  markLineHealth: markLineHealth,
  probeChannelLazy: probeChannelLazy,
  liveAutoNextLine: liveAutoNextLine,
  // v1.24：直播断流自动换源
  startEmbedStatePoll: startEmbedStatePoll,
  stopEmbedStatePoll: stopEmbedStatePoll,
  livePlayChannel: livePlayChannel,
  bindLiveControls: bindLiveControls,
  saveLiveSettings: saveLiveSettings,
  // v1.14：点播续播 + 自动换线 + 渐进式搜索
  vodAutoNextLine: vodAutoNextLine,
  openPlayer: openPlayer,
  doSearch: doSearch,
  addHistory: addHistory,
  renderStore: renderStore,
  fmtTime: fmtTime,
  // v1.16：上下集 + 跳过片头片尾
  switchEpisode: switchEpisode,
  updateEpButtons: updateEpButtons,
  getSkipSettings: getSkipSettings,
  handleSkipOnTimeUpdate: handleSkipOnTimeUpdate,
  resetSkipState: resetSkipState,
  playEpisode: playEpisode,
  // v1.17：失败源降级 + 配置四态 + 详情落盘
  benchRemaining: benchRemaining,
  benchActive: benchActive,
  benchFailed: benchFailed,
  benchAnswered: benchAnswered,
  benchLoad: benchLoad,
  BENCH: BENCH,
  classifyCfgRefresh: classifyCfgRefresh,
  detailHash: detailHash,
  detailDiskPut: detailDiskPut,
  detailDiskGet: detailDiskGet,
  // v1.18：播放器稳定性
  siteReferer: siteReferer,
  installHlsQualitySetting: installHlsQualitySetting,
  makeFlvLoader: makeFlvLoader,
  fallbackToExternalPlayer: fallbackToExternalPlayer,
  vodLineKey: vodLineKey,
  vodLineMark: vodLineMark,
  vodLineScore: vodLineScore,
  // v1.19：播放偏好记忆 / 缓冲提示 / 片尾自适应
  getPlayPrefs: getPlayPrefs,
  savePlayPrefs: savePlayPrefs,
  applyPlayPrefs: applyPlayPrefs,
  bindPlayPrefsRecorder: bindPlayPrefsRecorder,
  showBuffering: showBuffering,
  bindBufferingHint: bindBufferingHint,
  effectiveOutro: effectiveOutro,
  // v1.20：分类通用候选 / 自动换站 / 每部片独立跳过设置
  resolveCatTids: resolveCatTids,
  fetchCategoryFromOtherSites: fetchCategoryFromOtherSites,
  openCategory: openCategory,
  getSkipProfiles: getSkipProfiles,
  getSkipProfile: getSkipProfile,
  setSkipProfile: setSkipProfile,
  clearSkipProfile: clearSkipProfile,
  currentSkipTitle: currentSkipTitle,
  openSkipCfg: openSkipCfg,
  applySkipCfg: applySkipCfg,
  resetSkipCfg: resetSkipCfg,
  updateSkipCfgButton: updateSkipCfgButton,
  // v1.23：拼音首字母搜索 + 追剧更新提醒
  PY_GROUPS: PY_GROUPS,
  PY_IDX: PY_IDX,
  pyInitials: pyInitials,
  pyRemember: pyRemember,
  pyHas: pyHas,
  pyCandidates: pyCandidates,
  FOLLOW: FOLLOW,
  followKey: followKey,
  followEpInfo: followEpInfo,
  followHas: followHas,
  followToggle: followToggle,
  followMarkRead: followMarkRead,
  followMarkAllRead: followMarkAllRead,
  followActive: followActive,
  followSchedule: followSchedule,
  followOnViewChange: followOnViewChange,
  followStep: followStep,
  followCheckNow: followCheckNow,
  followBadge: followBadge,
  renderFollow: renderFollow,
  fetchChildrenAll: fetchChildrenAll,
  renderAggregatedAll: renderAggregatedAll,
};
