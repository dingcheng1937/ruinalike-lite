=== rpd_p_enter_reception ===
{ not has_flag("enter.reception_seen"):
    ~ set_flag("enter.reception_seen", true)
    # flash: white
    # closeup: img/closeups/rec_hanging_corpse.jpg ;; 惨白闪电劈过西侧雨窗外晃动的警员剪影
    # speaker: claire
    # mood: alert
    一道惨白闪电恰好劈过窗外——西侧走廊外竟然悬着一具警员尸体，正随着狂风缓缓晃动！
    # beat: 定睛望向窗外
    # shake: light
    # flash: white
    # closeup: img/closeups/south_window_zombie.jpg ;; 紧贴在高窗冰冷玻璃外抓挠的黑影
    # speaker: claire
    # mood: alert
    窗玻璃外紧贴着一道苍白腐烂的轮廓，湿冷掌印正死死拍在雨幕之中！克莱尔屏住呼吸强压下惊悸。
    -> DONE
}
-> DONE

=== rpd_p_act_rec_silhouette ===
# speaker: claire
绳索在风里吱呀作响……究竟发生了什么，才会逼得有人在警局里走上绝路。
-> DONE

=== rpd_p_act_rec_herb ===
{ has_flag("event.reception_herb_taken"):
    # speaker: claire
    服务台后的草药已经采走了。
    -> DONE
}
~ set_flag("event.reception_herb_taken", true)
~ add_item("green_herb", 1)
# flash: amber
# speaker: claire
在接待处服务台后找到一株【绿色草药】！单用能救急，若能找到红草就能调配成强效混合药剂。
-> DONE

=== rpd_p_act_rec_to_south ===
~ set_flag("world.reveal_west_hallway_south", true)
# speaker: claire
绕过服务台沿西侧长廊南段继续向前。
# returnToMap: west_hallway_south
-> DONE

=== rpd_p_act_rec_to_hall ===
# speaker: claire
穿过西侧卷帘门回到 1F 中央大厅。
# returnToMap: main_hall_1f
-> DONE

=== rpd_p_enter_west_south ===
{ not has_flag("enter.west_south_seen"):
    ~ set_flag("enter.west_south_seen", true)
    # speaker: claire
    暴雨砸在高高的铁框玻璃窗上，闪电间隙能瞥见外面晃动的丧尸影子——墙角正好靠着几块备用木板。
    -> DONE
}
-> DONE

=== rpd_p_act_south_boards ===
{ has_flag("event.boards_taken"):
    # speaker: claire
    墙边的封窗木板已经拿在手上了。
    -> DONE
}
~ set_flag("event.boards_taken", true)
~ add_item("wooden_boards", 1)
# flash: amber
# speaker: claire
扛起这捆【封窗木板】与铁钉——前面要是再遇到快碎掉的窗户，说不定能派上大用场！
-> DONE

=== rpd_p_act_south_records_door ===
# speaker: claire
这扇通往北翼的档案室双开木门从另一侧反锁着（门锁刻着梅花/红心记号），直路不通，只能先拐进旁边的作战室看看。
-> DONE

=== rpd_p_act_south_window ===
# speaker: claire
腐烂的手掌正贴着玻璃抓挠，幸好木框暂时还撑得住，得尽快离开这条走廊。
-> DONE

=== rpd_p_act_south_to_ops ===
~ set_flag("world.reveal_operations_room", true)
# speaker: claire
推开双开红门，步入 1F 作战室。
# returnToMap: operations_room
-> DONE

=== rpd_p_act_south_to_rec ===
# speaker: claire
退回 1F 西侧接待处。
# returnToMap: reception_1f
-> DONE

=== rpd_p_enter_operations ===
{ not has_flag("enter.operations_seen"):
    ~ set_flag("enter.operations_seen", true)
    # speaker: claire
    黑板上密密麻麻画着市区撤离红线，空气里混着冷掉的咖啡味与潮湿石膏粉尘。
    -> DONE
}
-> DONE

=== rpd_p_act_ops_map ===
{ has_flag("event.map_1f_taken"):
    # speaker: claire
    《R.P.D. 1F 警局平面图》已收录，完整楼层布局已在地图上显露。
    -> DONE
}
~ set_flag("event.map_1f_taken", true)
~ unlock_file("file_rpd_1f_map")
{ has_flag("event.ops_memo_taken") and has_flag("unlock.ops_window"):
    ~ complete_objective("rpd_p_claire_1f", "obj_west_ops")
    ~ start_objective("rpd_p_claire_1f", "obj_west_puzzles")
}
# flash: amber
# speaker: claire
从黑板图钉下取下【R.P.D. 1F 警局平面图】！现在打开平面图，整座一楼的走廊、档案室与东侧办公区轮廓都已一览无余。
-> DONE

=== rpd_p_act_ops_memo ===
{ has_flag("event.ops_memo_taken"):
    # speaker: claire
    《指挥室调拨备忘》已收录进档案册。
    -> DONE
}
~ set_flag("event.ops_memo_taken", true)
~ unlock_file("file_ops_memo")
{ has_flag("unlock.ops_window") and has_flag("event.map_1f_taken"):
    ~ complete_objective("rpd_p_claire_1f", "obj_west_ops")
    ~ start_objective("rpd_p_claire_1f", "obj_west_puzzles")
}
# speaker: claire
黑板下压着《指挥室调拨备忘》，记着西侧办公室保险柜密码与西翼封锁现状——已收录至档案册（F）。
-> DONE

=== rpd_p_act_ops_chain_door ===
# speaker: claire
内侧储藏室的铁门被拇指粗的铁链锁死了，普通小刀根本割不断——如果以后在东翼或二楼找到重型断线钳，一定得回来剪开它。
-> DONE

=== rpd_p_act_ops_coffee ===
# speaker: claire
桌上的半杯黑咖啡还残留着一点温度，隔离白板上的“100% 失控”红字刺痛双眼……几小时前这里还有人坚守。
-> DONE

=== rpd_p_act_ops_shortcut ===
{ has_flag("unlock.ops_window"):
    ~ set_flag("world.reveal_west_hallway_north", true)
    # speaker: claire
    踩上木箱翻过北侧捷径窗门，前往 1F 西侧走廊北段。
    # returnToMap: west_hallway_north
    -> DONE
}
~ set_flag("unlock.ops_window", true)
~ set_flag("world.reveal_west_hallway_north", true)
{ has_flag("event.ops_memo_taken") and has_flag("event.map_1f_taken"):
    ~ complete_objective("rpd_p_claire_1f", "obj_west_ops")
    ~ start_objective("rpd_p_claire_1f", "obj_west_puzzles")
}
# flash: amber
# closeup: img/closeups/ops_window_crate.jpg ;; 叠放在作战室北墙高窗下的垫脚木箱
# speaker: claire
作战室北墙高窗插销似乎还能从里侧拨开……先把窗下的木箱稳稳踩实。
# beat: 踩稳木箱拨开窗栓
# speaker: claire
踩上垫脚木箱拨开北墙高窗的插销——窗外正是 1F 西侧走廊北段！以后穿行西翼再也不用绕远了。
# returnToMap: west_hallway_north
-> DONE

=== rpd_p_act_ops_to_south ===
# speaker: claire
退出红门，回到 1F 西侧长廊南段。
# returnToMap: west_hallway_south
-> DONE

=== rpd_p_enter_west_north ===
{ not has_flag("enter.west_north_seen"):
    ~ set_flag("enter.west_north_seen", true)
    # flash: white
    # speaker: claire
    # mood: alert
    手电光刚扫过阴暗拐角，墙面上三道深可见砖的骇人爪痕便映入眼帘——紧接着破窗处传来了低吼！
    -> DONE
}
-> DONE

=== rpd_p_act_west_ambush ===
{ has_flag("event.west_ambush_cleared"):
    # speaker: claire
    北段走廊的高窗已经处理妥当，几扇关键门道均已畅通。
    -> DONE
}
# closeup: img/closeups/wh_shells_floor.jpg ;; 破窗下方散落一地的空弹壳与碎玻璃
# shake: heavy
# speaker: claire
# mood: alert
雷声炸响的瞬间玻璃窗哗啦裂开，窗外黑影正试图挤进狭长的西侧通道，恰好卡在办公室、保管室与暗房门前！
* { has_item("wooden_boards", 1) } [使用【封窗木板】迅速钉死晃动的破窗（无伤通过）]
    ~ remove_item("wooden_boards", 1)
    ~ set_flag("event.west_ambush_cleared", true)
    # closeup: img/closeups/wh_boarded_window.jpg ;; 被粗木板死死钉封住的北段走廊破窗
    # flash: amber
    # speaker: claire
    咔咔几声把木板死死抵在窗框上钉紧，外头的抓挠声立刻被隔绝在雨夜里——走廊终于安全了。
    -> DONE
* [趁黑影尚未彻底挤入，低身贴墙快速穿过走廊]
    ~ damage_hp(15)
    ~ set_flag("event.west_ambush_cleared", true)
    # shake: light
    # speaker: claire
    # mood: injured
    屏住呼吸贴着内侧墙根擦过碎玻璃（手臂轻微划伤 -15 HP），总算有惊无险穿过狭长走廊，几扇门就在眼前。
    -> DONE

=== rpd_p_act_wh_claw_marks ===
# closeup: img/closeups/claw_marks.jpg ;; 西侧走廊北段水泥墙面三道深邃的非人利爪抓痕
# speaker: claire
三道平行爪痕斜斜劈进水泥墙面，普通丧尸绝不可能留下这种力道……二楼恐怕潜伏着更可怕的怪物。
-> DONE

=== rpd_p_act_wh_to_office ===
~ set_flag("world.reveal_west_office", true)
# speaker: claire
推开木门步入 1F 西侧办公室。
# returnToMap: west_office
-> DONE

=== rpd_p_act_wh_to_sdr ===
~ set_flag("world.reveal_safety_deposit_room", true)
# speaker: claire
推开厚重铁门步入 1F 保管室。
# returnToMap: safety_deposit_room
-> DONE

=== rpd_p_act_wh_to_dark ===
~ set_flag("world.reveal_dark_room_1f", true)
# speaker: claire
暗红安全灯正从门缝透出暖光——终于到了 1F 暗房安全屋。
# returnToMap: dark_room_1f
-> DONE

=== rpd_p_act_wh_to_ops ===
# speaker: claire
踩上窗台翻回 1F 作战室。
# returnToMap: operations_room
-> DONE

=== rpd_p_enter_west_office ===
{ not has_flag("enter.west_office_seen"):
    ~ set_flag("enter.west_office_seen", true)
    # speaker: claire
    绿色台灯静静亮在空荡的办公桌前，头顶彩色气球与迎新横幅显得格外刺眼——里昂大概也是今晚刚来报到的新人吧。
    -> DONE
}
-> DONE

=== rpd_p_act_rookie_guide ===
{ has_flag("event.rookie_guide_taken"):
    # speaker: claire
    《新人报道指南》已收录至档案册。
    -> DONE
}
~ set_flag("event.rookie_guide_taken", true)
~ unlock_file("file_rookie_guide")
# speaker: claire
桌面上摊着马文为新警员准备的《新人报道指南》，记着左右两把字母锁的解法——已收录至档案册（F）。
-> DONE

=== rpd_p_act_desk_left ===
{ has_flag("event.desk_left_open"):
    # speaker: claire
    左侧抽屉已经打开。
    -> DONE
}
# puzzle: preset:desk_left
[PUZZLE]
-> DONE

=== rpd_p_act_desk_left_ok ===
~ set_flag("event.desk_left_open", true)
~ add_item("speed_loader", 1)
~ add_flag("phase.puzzles_solved", 1)
{ has_flag("event.desk_left_open") and has_flag("event.desk_right_open") and has_flag("event.west_safe_open") and has_flag("event.sdr_locker_open"):
    ~ complete_objective("rpd_p_claire_1f", "obj_west_puzzles")
    ~ start_objective("rpd_p_claire_1f", "obj_darkroom_finale")
}
# flash: amber
# speaker: claire
拨正 N-E-D！左侧抽屉弹开，里面放着【SLS 60 快速装弹器】——正好适配克莱尔的左轮手枪！
-> DONE

=== rpd_p_act_desk_left_fail ===
# speaker: claire
铜锁纹丝不动——查阅档案册里的《新人报道指南》左侧座位图。
-> DONE

=== rpd_p_act_desk_right ===
{ has_flag("event.desk_right_open"):
    # speaker: claire
    右侧抽屉已经打开。
    -> DONE
}
# puzzle: preset:desk_right
[PUZZLE]
-> DONE

=== rpd_p_act_desk_right_ok ===
~ set_flag("event.desk_right_open", true)
~ add_item("red_herb", 1)
~ add_flag("phase.puzzles_solved", 1)
{ has_flag("event.desk_left_open") and has_flag("event.desk_right_open") and has_flag("event.west_safe_open") and has_flag("event.sdr_locker_open"):
    ~ complete_objective("rpd_p_claire_1f", "obj_west_puzzles")
    ~ start_objective("rpd_p_claire_1f", "obj_darkroom_finale")
}
# flash: amber
# speaker: claire
拨正 M-R-G！右侧抽屉弹开，里面藏着一株【红色草药】——打开「随身证物箱 (I)」可与绿色草药调配为混合草药！
-> DONE

=== rpd_p_act_desk_right_fail ===
# speaker: claire
密码不对——查阅档案册里的《新人报道指南》右侧座位图。
-> DONE

=== rpd_p_act_west_safe ===
{ has_flag("event.west_safe_open"):
    # speaker: claire
    角落保险柜已经打开过了。
    -> DONE
}
# puzzle: preset:west_safe
[PUZZLE]
-> DONE

=== rpd_p_act_west_safe_ok ===
~ set_flag("event.west_safe_open", true)
~ add_item("hip_pouch", 1)
~ add_flag("phase.puzzles_solved", 1)
{ has_flag("event.desk_left_open") and has_flag("event.desk_right_open") and has_flag("event.west_safe_open") and has_flag("event.sdr_locker_open"):
    ~ complete_objective("rpd_p_claire_1f", "obj_west_puzzles")
    ~ start_objective("rpd_p_claire_1f", "obj_darkroom_finale")
}
# flash: amber
# speaker: claire
左 9、右 15、左 7——转盘咔哒落锁！柜内取出一只警用【皮革腰包】。
-> DONE

=== rpd_p_act_west_safe_fail ===
# speaker: claire
保险柜转盘没有弹开——打开档案册看看《指挥室调拨备忘》。
-> DONE

=== rpd_p_act_wo_banner ===
# speaker: claire
彩色纸条上拼着“WELCOME LEON”——没人想到他上班的第一天会变成地狱。
-> DONE

=== rpd_p_act_wo_spade_door ===
# speaker: claire
东墙木门把手刻着醒目的黑桃记号，直通 1F 中央大厅。没有三楼的黑桃钥匙暂时打不开它。
-> DONE

=== rpd_p_act_wo_to_wh ===
# speaker: claire
离开西侧办公室，回到 1F 西侧走廊北段。
# returnToMap: west_hallway_north
-> DONE

=== rpd_p_enter_sdr ===
{ not has_flag("enter.sdr_seen"):
    ~ set_flag("enter.sdr_seen", true)
    # speaker: claire
    一排排冰冷的铁皮储物柜占满整间屋子，电路控制面板角落闪着微弱蓝光。
    -> DONE
}
-> DONE

=== rpd_p_act_sdr_note ===
{ has_flag("event.locker_note_taken"):
    # speaker: claire
    《保管室与储物柜巡检表》已在档案册中。
    -> DONE
}
~ set_flag("event.locker_note_taken", true)
~ unlock_file("file_locker_note")
# speaker: claire
台面上的《保管室与储物柜巡检表》注明按键 2 与 3 已丢失，目前可直接开启【106】与【109】号柜——已收录至档案册（F）。
-> DONE

=== rpd_p_act_sdr_keypad ===
{ has_flag("event.sdr_locker_open") and has_flag("event.sdr_locker_109_open"):
    # speaker: claire
    106 号与 109 号证物柜均已开启。
    -> DONE
}
# speaker: claire
按键终端屏幕上缺失了 2 与 3 键，但其余数字键仍能响应对应编号的证物柜。
* { not has_flag("event.sdr_locker_open") } [操作终端：排查 106 号证物胶卷柜]
    # puzzle: preset:sdr_keypad
    [PUZZLE]
    -> DONE
* { not has_flag("event.sdr_locker_109_open") } [操作终端：排查 109 号备用补给柜]
    # puzzle: preset:sdr_keypad_109
    [PUZZLE]
    -> DONE
+ [暂时离开终端]
    -> DONE

=== rpd_p_act_sdr_keypad_ok ===
~ set_flag("event.sdr_locker_open", true)
~ add_item("roll_film", 1)
~ add_flag("phase.puzzles_solved", 1)
{ has_flag("event.desk_left_open") and has_flag("event.desk_right_open") and has_flag("event.west_safe_open") and has_flag("event.sdr_locker_open"):
    ~ complete_objective("rpd_p_claire_1f", "obj_west_puzzles")
    ~ start_objective("rpd_p_claire_1f", "obj_darkroom_finale")
}
# closeup: img/closeups/sdr_locker_106.jpg ;; 106 号证物铁皮柜弹开后露出的未冲洗胶卷
# flash: amber
# speaker: claire
输入 106——电子锁咔哒弹开！柜内躺着一卷【未冲洗胶卷（纪念雕像）】，可以拿去 1F 暗房显影！
-> DONE

=== rpd_p_act_sdr_keypad_fail ===
# speaker: claire
终端发出错误蜂鸣——2 与 3 键已遗失，查看《保管室与储物柜巡检表》确认可用编号。
-> DONE

=== rpd_p_act_sdr_109_ok ===
~ set_flag("event.sdr_locker_109_open", true)
~ add_item("first_aid_spray", 1)
# flash: amber
# speaker: claire
输入 109——右侧备用柜应声弹开！里面封存着一罐备用的【急救喷雾】。
-> DONE

=== rpd_p_act_sdr_109_fail ===
# speaker: claire
终端发出错误蜂鸣——再对照《保管室与储物柜巡检表》确认 109 号备用柜编号。
-> DONE

=== rpd_p_act_sdr_gm79 ===
# closeup: img/closeups/gm79_case.jpg ;; 1F 保管室防弹玻璃武器柜内封存的 GM 79 榴弹发射器
# speaker: claire
防弹玻璃背后架着一具 GM 79 榴弹发射器。面板注明需要 2F 美术室的武器柜钥匙卡，上楼之后一定要回来拿它！
-> DONE

=== rpd_p_act_sdr_to_wh ===
# speaker: claire
推门离开保管室，回到 1F 西侧走廊北段。
# returnToMap: west_hallway_north
-> DONE

=== rpd_p_enter_dark_room ===
{ not has_flag("enter.dark_room_seen"):
    ~ set_flag("enter.dark_room_seen", true)
    # speaker: claire
    暗红的安全灯照着显影槽与打字机，外头雨夜的嘶吼仿佛被门板隔在另一个世界。总算有一处能喘口气的落脚点了。
    -> DONE
}
-> DONE

=== rpd_p_act_dark_sink ===
{ has_flag("event.film_developed"):
    # speaker: claire
    胶卷已经冲洗显影完毕。
    -> DONE
}
{ has_item("roll_film", 1):
    # speaker: claire
    暗房显影水槽正散发着刺鼻的定影液气味，手里的【未冲洗胶卷（纪念雕像）】正好可以浸入冲洗。
    * [将【未冲洗胶卷】浸入显影槽冲洗]
        ~ remove_item("roll_film", 1)
        ~ set_flag("event.film_developed", true)
        ~ unlock_file("file_developed_photo")
        # closeup: img/closeups/dark_sink_tray.jpg ;; 浸泡在暗红显影液槽中的相纸
        # speaker: claire
        关上遮光帘，将胶卷小心浸入显影液槽缓缓晃动……
        # beat: 观察相纸显影
        # closeup: img/closeups/developed_photo.jpg ;; 暗房显影槽中浮现出 2F S.T.A.R.S. 办公室与雕像影像的黑白相纸
        # flash: amber
        # speaker: claire
        黑白相纸逐渐浮现出二楼 S.T.A.R.S. 办公室与雕像底座的影像！《显影照片》已收录至档案册（F）。
        -> DONE
    + [先保留胶卷，稍后再洗]
        -> DONE
}
# speaker: claire
暗房显影槽准备就绪，去 1F 保管室开启 106 号柜就能找到未冲洗胶卷。
-> DONE

=== rpd_p_act_dark_typewriter ===
{ has_flag("event.chapter_one_done"):
    # speaker: claire
    第一章的整备记录已保存妥当，仍可在打字机前随时存档。
    + [在打字机上记录当前进度]
        # openSave
        -> DONE
    + [离开打字机]
        -> DONE
}
# speaker: claire
暗红安全灯照在老式打字机色带上，这里能稳妥记录当前探索进度。
+ [在打字机上记录当前进度]
    # openSave
    -> DONE
* { has_flag("event.film_developed") and has_flag("event.desk_left_open") and has_flag("event.desk_right_open") and has_flag("event.west_safe_open") } [确认 1F 探索与整备完毕，写下第一章完结记录]
    ~ set_flag("event.chapter_one_done", true)
    ~ complete_objective("rpd_p_claire_1f", "obj_darkroom_finale")
    ~ complete_quest("rpd_p_claire_1f")
    # flash: white
    # titleCard: 第一章完 · 1F 探索达成 ;; 克莱尔表关 · 浣熊市警局 ;; 胶卷显影完毕，整备就绪
    # speaker: claire
    咔哒一声敲下色带——呼吸终于稳了下来。胶卷显影与一楼整备全部完成，接下来就是沿着门外楼梯登上二楼，继续寻找克里斯的线索！
    -> DONE
+ [暂不操作，先检查其余房间]
    -> DONE

=== rpd_p_act_dark_rest ===
{ has_flag("event.dark_rested"):
    # speaker: claire
    安全屋桌面上的备用绷带已经用过了。
    -> DONE
}
~ set_flag("event.dark_rested", true)
~ heal_hp(25)
# speaker: claire
在暗红灯光下清理好伤口、调整好呼吸（恢复 +25 HP）。
-> DONE

=== rpd_p_act_dark_2f_stairs ===
# speaker: claire
门外石梯向上延伸入漆黑的二楼。等这一章整备结束，下一站就是 2F 淋浴间、S.T.A.R.S. 办公室以及三楼的黑桃钥匙了。
-> DONE

=== rpd_p_act_dark_to_wh ===
# speaker: claire
离开暗房安全屋，回到 1F 西侧走廊北段。
# returnToMap: west_hallway_north
-> DONE

=== rpd_p_act_rec_visitor_book ===
{ not has_flag("event.visitor_book_taken"):
    ~ set_flag("event.visitor_book_taken", true)
    ~ unlock_file("file_visitor_book")
    # flash: amber
    # speaker: claire
    翻开浸湿的前台登记簿，9 月 28 日之后再也没有平民签入记录……《接待室访客登记簿》已收录。
    -> DONE
}
# speaker: claire
登记簿最后一页停留在 9 月 28 日深夜，昨晚过后整座警局就彻底与外界断联了。
-> DONE

=== rpd_p_act_south_trolley ===
{ not has_flag("event.south_trolley_checked"):
    ~ set_flag("event.south_trolley_checked", true)
}
# speaker: claire
翻倒的金属推车旁散落着拆封的急救纱布与对讲机电池，看起来警员是在慌乱撤往作战室时撞翻了它。
-> DONE

=== rpd_p_act_ops_radio ===
{ not has_flag("event.evac_order_taken"):
    ~ set_flag("event.evac_order_taken", true)
    ~ unlock_file("file_evac_order")
    # flash: amber
    # speaker: claire
    从白板夹层取下折起的红字简报——上面标出了从北墙高窗爬箱绕行北段走廊的撤离路线。《作战室紧急撤离通告》已收录。
    -> DONE
}
# speaker: claire
简报再次提醒：一楼外围出口已全部锁死，必须善用作战室北侧高窗穿行西翼。
-> DONE

=== rpd_p_act_wh_shells ===
{ not has_flag("event.wh_shells_checked"):
    ~ set_flag("event.wh_shells_checked", true)
}
# closeup: img/closeups/wh_shells_floor.jpg ;; 散落在走廊地面积水中的空弹壳与碎玻璃
# speaker: claire
地砖缝里滚落着好几枚大口径散弹空壳，玻璃渣一直溅到暗房门口——哪怕开枪也只勉强拖延了它们片刻。
-> DONE

=== rpd_p_act_wo_nameplates ===
# closeup: img/closeups/wo_nameplates_left.jpg ;; 左侧工位铭牌：Neil Carlsen / Elliot Edward
# speaker: claire
新人桌左侧的两张工位铭牌分别是 Neil Carlsen（N）与 Elliot Edward（E）——对照中间的 David（D），首字母拼起来正好是 NED！
# beat: 查看右侧同事工位铭牌
# closeup: img/closeups/wo_nameplates_right.jpg ;; 右侧工位铭牌：Marvin Branagh 等警员名牌
# speaker: claire
另一侧工位铭牌列着 Marvin Branagh（M）与 Rita、George 的名字——按《新人报道指南》排列首字母，右侧铜锁多半就是 MRG。
-> DONE

=== rpd_p_act_wo_welcome_card ===
{ not has_flag("event.welcome_card_taken"):
    ~ set_flag("event.welcome_card_taken", true)
    ~ unlock_file("file_welcome_card")
    # closeup: img/closeups/wo_rookie_note.jpg ;; 新人桌面上同事留给里昂的欢迎卡片
    # flash: amber
    # speaker: claire
    桌面压着一张写给新人警员“里昂·S·肯尼迪”的入职欢迎卡……连祝贺的话都还没来得及说出口。《欢迎新人便笺》已收录。
    -> DONE
}
# closeup: img/closeups/wo_rookie_note.jpg ;; 新人桌面上同事留给里昂的欢迎卡片
# speaker: claire
真希望这位名叫里昂的新人此刻还安全在警局某处。
-> DONE

=== rpd_p_act_sdr_manifest ===
{ not has_flag("event.sdr_manifest_checked"):
    ~ set_flag("event.sdr_manifest_checked", true)
}
# closeup: img/closeups/sdr_locker_106.jpg ;; 保管室铁皮柜上贴着的 106 与 109 号证物登记签
# speaker: claire
柜门铁签记录着：106 号柜封存着纪念雕像相关胶卷，109 号柜则是警员备用急救物资——偏偏终端坏掉了 2 和 3 两个按键。
-> DONE

=== rpd_p_act_dark_photo_wall ===
{ not has_flag("event.stars_photo_taken"):
    ~ set_flag("event.stars_photo_taken", true)
    ~ unlock_file("file_stars_photo_note")
    # flash: amber
    # speaker: claire
    显影台旁压着一张底片标签纸，记录着二楼 S.T.A.R.S. 办公室与秘密通道的冲洗备忘。《显影室档案便条》已收录。
    -> DONE
}
# speaker: claire
暗房里的显影药水依然有效，只要手头有未冲洗胶卷就能立刻在这里显影查看。
-> DONE
