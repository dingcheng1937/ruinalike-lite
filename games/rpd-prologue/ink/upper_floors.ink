=== rpd_p_act_lion_statue ===
{ has_flag("event.lion_taken"):
    # speaker: leon
    狮子徽章已经取下了。
    -> DONE
}
# puzzle: preset:lion_statue
[PUZZLE]
-> DONE

=== rpd_p_act_lion_ok ===
~ set_flag("event.lion_taken", true)
~ add_item("medallion_lion", 1)
~ add_flag("phase.medallions", 1)
{ has_flag("event.lion_taken") and has_flag("event.unicorn_taken") and has_flag("event.maiden_taken"):
    ~ complete_objective("rpd_p_three_medallions", "obj_medallions")
    ~ start_objective("rpd_p_three_medallions", "obj_goddess_gate")
}
# flash: amber
# speaker: leon
狮子—枝叶—飞鸟对齐！石像底座咔哒弹开，【狮子徽章】入手！
-> DONE

=== rpd_p_act_lion_fail ===
# speaker: leon
石盘纹丝不动——打开档案册（F）对照《警官笔记本》的狮子雕像插图。
-> DONE

=== rpd_p_act_mh2_to_wait ===
{ has_flag("unlock.spade_waiting"):
    ~ set_flag("world.reveal_waiting_room_2f", true)
    # speaker: leon
    候客室黑桃门已开启。
    # returnToMap: waiting_room_2f
    -> DONE
}
{ has_item("spade_key", 1):
    ~ set_flag("unlock.spade_waiting", true)
    ~ set_flag("world.reveal_waiting_room_2f", true)
    ~ add_flag("phase.spade_doors", 1)
    # flash: amber
    # speaker: leon
    用黑桃钥匙扭开 2F 候客室木门！
    # returnToMap: waiting_room_2f
    -> DONE
}
# speaker: leon
候客室门锁刻着黑桃标志，需先从 3F 取回黑桃钥匙。
-> DONE

=== rpd_p_act_mh2_to_lib ===
{ has_flag("unlock.spade_library"):
    ~ set_flag("world.reveal_library_2f", true)
    # speaker: leon
    图书室黑桃门已开启。
    # returnToMap: library_2f
    -> DONE
}
{ has_item("spade_key", 1):
    ~ set_flag("unlock.spade_library", true)
    ~ set_flag("world.reveal_library_2f", true)
    ~ add_flag("phase.spade_doors", 1)
    # flash: amber
    # speaker: leon
    用黑桃钥匙打开图书室与大厅二层之间的黑桃门！二层东西两翼贯通了。
    # returnToMap: library_2f
    -> DONE
}
# speaker: leon
图书室与大厅二层相隔着一扇黑桃锁门。
-> DONE

=== rpd_p_act_mh2_to_1f ===
# speaker: leon
沿大厅宏伟阶梯下行回到 1F 中央大厅。
# returnToMap: main_hall_1f
-> DONE

=== rpd_p_act_wait_safe ===
{ has_flag("event.wait_safe_open"):
    # speaker: leon
    候客室保险柜已经打开。
    -> DONE
}
# puzzle: preset:wait_safe
[PUZZLE]
-> DONE

=== rpd_p_act_wait_safe_ok ===
~ set_flag("event.wait_safe_open", true)
~ add_item("first_aid_spray", 1)
# flash: amber
# speaker: leon
左 6、右 2、左 11——候客室保险柜弹开，取得一瓶急救喷雾。
-> DONE

=== rpd_p_act_wait_safe_fail ===
# speaker: leon
刻度不对——翻阅《S.T.A.R.S. 内部备忘录》确认候客室保险柜密码。
-> DONE

=== rpd_p_act_wait_to_mh2 ===
# speaker: leon
穿过黑桃门回到 2F 大厅二层。
# returnToMap: main_hall_2f
-> DONE

=== rpd_p_act_shower_locker ===
{ has_flag("event.shower_locker_open"):
    # speaker: leon
    淋浴间储物柜已经空了。
    -> DONE
}
# puzzle: preset:shower_locker
[PUZZLE]
-> DONE

=== rpd_p_act_shower_locker_ok ===
~ set_flag("event.shower_locker_open", true)
~ add_item("first_aid_spray", 1)
# flash: amber
# speaker: leon
拨正 C-A-P！更衣柜门弹开，取得一瓶急救喷雾。
-> DONE

=== rpd_p_act_shower_locker_fail ===
# speaker: leon
三字母锁没有松动——线索在《保管室与储物柜巡检表》里。
-> DONE

=== rpd_p_act_shower_to_stars ===
~ set_flag("world.reveal_stars_office_2f", true)
# speaker: leon
推开 S.T.A.R.S. 办公室门，空气中飘着陈旧咖啡与硝烟味。
# returnToMap: stars_office_2f
-> DONE

=== rpd_p_act_shower_to_lounge ===
~ set_flag("world.reveal_lounge_2f", true)
# speaker: leon
南下进入 2F 休息室。
# returnToMap: lounge_2f
-> DONE

=== rpd_p_act_shower_to_3f ===
~ set_flag("world.reveal_west_stairs_3f", true)
# speaker: leon
沿西侧楼梯继续向上，前往 3F 西侧走廊。
# returnToMap: west_stairs_3f
-> DONE

=== rpd_p_act_shower_to_1f ===
# speaker: leon
沿西侧楼梯下行回到 1F 暗房安全屋。
# returnToMap: dark_room_1f
-> DONE

=== rpd_p_act_stars_battery ===
{ has_flag("event.battery_taken"):
    # speaker: leon
    9V 电池已经取走。
    -> DONE
}
~ set_flag("event.battery_taken", true)
~ add_item("battery_9v", 1)
# flash: amber
# speaker: leon
在军械桌上拿到 9V 电池！打开「随身证物箱 (I)」即可与电子装置组合成 C4 引爆器。
-> DONE

=== rpd_p_act_stars_memo ===
{ has_flag("event.stars_memo_taken"):
    # speaker: leon
    《S.T.A.R.S. 内部备忘录》已收录至档案册。
    -> DONE
}
~ set_flag("event.stars_memo_taken", true)
~ unlock_file("file_stars_memo")
# speaker: leon
桌上的《S.T.A.R.S. 内部备忘录》记录着 2F 候客室保险柜与 3F 梯子捷径，已收录档案册（F）。
-> DONE

=== rpd_p_act_stars_to_shower ===
# speaker: leon
返回 2F 淋浴间储物廊。
# returnToMap: shower_room_2f
-> DONE

=== rpd_p_act_unicorn_statue ===
{ has_flag("event.unicorn_taken"):
    # speaker: leon
    独角兽徽章已经取下。
    -> DONE
}
# puzzle: preset:unicorn_statue
[PUZZLE]
-> DONE

=== rpd_p_act_unicorn_ok ===
~ set_flag("event.unicorn_taken", true)
~ add_item("medallion_unicorn", 1)
~ add_flag("phase.medallions", 1)
{ has_flag("event.lion_taken") and has_flag("event.unicorn_taken") and has_flag("event.maiden_taken"):
    ~ complete_objective("rpd_p_three_medallions", "obj_medallions")
    ~ start_objective("rpd_p_three_medallions", "obj_goddess_gate")
}
# flash: amber
# speaker: leon
双鱼—蝎子—水瓶对齐！独角兽底座弹开，【独角兽徽章】入手！
-> DONE

=== rpd_p_act_unicorn_fail ===
# speaker: leon
雕像没有反应——去档案册对照《警官笔记本》第二幅独角兽插图。
-> DONE

=== rpd_p_act_lounge_to_lib ===
~ set_flag("world.reveal_library_2f", true)
# speaker: leon
东行步入 2F 图书室。
# returnToMap: library_2f
-> DONE

=== rpd_p_act_lounge_to_shower ===
# speaker: leon
返回 2F 淋浴间储物廊。
# returnToMap: shower_room_2f
-> DONE

=== rpd_p_act_lib_spade ===
{ has_flag("unlock.spade_library"):
    ~ set_flag("world.reveal_main_hall_2f", true)
    # speaker: leon
    穿过黑桃捷径门直抵 2F 大厅二层。
    # returnToMap: main_hall_2f
    -> DONE
}
{ has_item("spade_key", 1):
    ~ set_flag("unlock.spade_library", true)
    ~ set_flag("world.reveal_main_hall_2f", true)
    ~ add_flag("phase.spade_doors", 1)
    # flash: amber
    # speaker: leon
    黑桃钥匙打开图书室捷径门！现在从 2F 西翼可直接穿行至大厅二层。
    # returnToMap: main_hall_2f
    -> DONE
}
# speaker: leon
这扇连接大厅二层的门刻着黑桃记号，需从 3F 取回黑桃钥匙。
-> DONE

=== rpd_p_act_lib_to_lounge ===
# speaker: leon
退回 2F 休息室。
# returnToMap: lounge_2f
-> DONE

=== rpd_p_act_3f_locker ===
{ has_flag("event.locker_3f_open"):
    # speaker: leon
    三楼走廊储物柜已经打开。
    -> DONE
}
# puzzle: preset:locker_3f
[PUZZLE]
-> DONE

=== rpd_p_act_3f_locker_ok ===
~ set_flag("event.locker_3f_open", true)
~ add_item("first_aid_spray", 1)
# flash: amber
# speaker: leon
拨正 D-C-M！储物柜里还有一瓶完好的急救喷雾。
-> DONE

=== rpd_p_act_3f_locker_fail ===
# speaker: leon
密码不对——翻阅档案册里的《保管室与储物柜巡检表》。
-> DONE

=== rpd_p_act_3f_to_storage ===
~ set_flag("world.reveal_west_storage_3f", true)
# speaker: leon
推门进入 3F 西侧储藏室。
# returnToMap: west_storage_3f
-> DONE

=== rpd_p_act_3f_to_2f ===
# speaker: leon
沿西侧楼梯下行回到 2F 淋浴间储物廊。
# returnToMap: shower_room_2f
-> DONE

=== rpd_p_act_spade_key ===
{ has_flag("event.spade_key_taken"):
    # speaker: leon
    黑桃钥匙已经拿在手上了。
    -> DONE
}
~ set_flag("event.spade_key_taken", true)
~ add_item("spade_key", 1)
# flash: amber
# speaker: leon
从铁桌上拿走【黑桃钥匙】！它能打开 1F 西办公室、2F 图书室与 2F 候客室全部三扇黑桃捷径门。
-> DONE

=== rpd_p_act_c4_barricade ===
{ has_flag("world.c4_blasted"):
    ~ set_flag("world.reveal_maiden_chamber_3f", true)
    # speaker: leon
    穿过炸开的墙体缺口前往 3F 少女雕像密室。
    # returnToMap: maiden_chamber_3f
    -> DONE
}
{ has_item("c4_detonator", 1):
    ~ remove_item("c4_detonator", 1)
    ~ set_flag("world.c4_blasted", true)
    ~ set_flag("world.reveal_maiden_chamber_3f", true)
    # flash: white
    # speaker: leon
    将 C4 引爆器接上炸药后退至铁架后方——轰隆一声巨响，木栅铁门连同砖墙被炸出豁口！
    # returnToMap: maiden_chamber_3f
    -> DONE
}
# speaker: leon
铁门绑着未接雷管的 C4 炸药，需要先在证物箱把「电子装置 + 9V 电池」组合成 C4 引爆器。
-> DONE

=== rpd_p_act_ladder_drop ===
{ has_flag("unlock.library_drop"):
    ~ set_flag("world.reveal_library_2f", true)
    # speaker: leon
    抓住踢落的木梯，顺势直降 2F 图书室！
    # returnToMap: library_2f
    -> DONE
}
~ set_flag("unlock.library_drop", true)
~ set_flag("world.reveal_library_2f", true)
# flash: amber
# speaker: leon
用力踹下地板活门上的木梯！一条单向直降 2F 图书室的快速捷径被打通了。
# returnToMap: library_2f
-> DONE

=== rpd_p_act_storage_to_3f ===
# speaker: leon
退回 3F 西侧走廊。
# returnToMap: west_stairs_3f
-> DONE

=== rpd_p_act_maiden_statue ===
{ has_flag("event.maiden_taken"):
    # speaker: leon
    少女徽章已经取走，快趁丧尸围拢前回到 1F 中央大厅！
    -> DONE
}
# puzzle: preset:maiden_statue
[PUZZLE]
-> DONE

=== rpd_p_act_maiden_ok ===
~ set_flag("event.maiden_taken", true)
~ add_item("medallion_maiden", 1)
~ add_flag("phase.medallions", 1)
{ has_flag("event.lion_taken") and has_flag("event.unicorn_taken") and has_flag("event.maiden_taken"):
    ~ complete_objective("rpd_p_three_medallions", "obj_medallions")
    ~ start_objective("rpd_p_three_medallions", "obj_goddess_gate")
}
# flash: amber
# speaker: leon
少女—弓箭—毒蛇对齐！取下【少女徽章】的瞬间，天花板震落碎石，一头被爆炸惊动的丧尸从浓烟中扑了过来——
* { has_item("combat_knife", 1) and has_flag("status.knife_uses") } [横刀架开利爪顺势抽身（消耗 1 点小刀耐久）]
    ~ add_flag("status.knife_uses", -1)
    # speaker: leon
    惊险架开扑击夺路后撤！三枚徽章全部齐集，立刻下楼回到 1F 中央大厅！
    -> DONE
* [顶着碎石撞开黑影突围]
    ~ damage_hp(30)
    # speaker: leon
    被抓伤肩头忍痛撞开通路（-30 HP）！三枚徽章已全数入手，快回到 1F 中央大厅女神像！
    -> DONE

=== rpd_p_act_maiden_fail ===
# speaker: leon
符号不对——查阅档案册里《警官笔记本》第三幅少女雕像插图。
-> DONE

=== rpd_p_act_maiden_back ===
# speaker: leon
穿过硝烟缺口退回 3F 西侧储藏室。
# returnToMap: west_storage_3f
-> DONE
