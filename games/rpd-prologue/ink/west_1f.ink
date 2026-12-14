=== rpd_p_act_rec_note ===
{ has_flag("event.rookie_guide_taken"):
    # speaker: leon
    《新人报道指南》已收录至档案册。
    -> DONE
}
~ set_flag("event.rookie_guide_taken", true)
~ unlock_file("file_rookie_guide")
# speaker: leon
长椅上放着马文提前印好的《新人报道指南》，已收录至档案册（F）——里面写着西侧办公室双密码锁的规律。
-> DONE

=== rpd_p_act_rec_to_ops ===
~ set_flag("world.reveal_operations_room", true)
# speaker: leon
推开双开红门，前往 1F 作战室。
# returnToMap: operations_room
-> DONE

=== rpd_p_act_rec_to_west_hall ===
~ set_flag("world.reveal_west_hallway_1f", true)
# speaker: leon
绕过拐角，前方是 1F 西侧走廊。
# returnToMap: west_hallway_1f
-> DONE

=== rpd_p_act_rec_to_hall ===
# speaker: leon
穿过西侧卷帘门回到 1F 中央大厅。
# returnToMap: main_hall_1f
-> DONE

=== rpd_p_act_ops_memo ===
{ has_flag("event.ops_memo_taken"):
    # speaker: leon
    作战室调拨备忘已收录至档案册。
    -> DONE
}
~ set_flag("event.ops_memo_taken", true)
~ unlock_file("file_ops_memo")
# speaker: leon
黑板下的单据是《指挥室调拨备忘》，记着西侧办公室保险柜的刻度密码——已收录至档案册（F）。
-> DONE

=== rpd_p_act_ops_gadget ===
{ has_flag("event.gadget_taken"):
    # speaker: leon
    作战室储藏柜里的电子装置已经拿走了。
    -> DONE
}
{ has_item("bolt_cutters", 1):
    ~ set_flag("event.gadget_taken", true)
    ~ add_item("electronic_gadget", 1)
    # flash: amber
    # speaker: leon
    用断线钳咔嚓剪断铁链，从军用箱取出电子引爆装置！侧面的 9V 电池槽还空着。
    -> DONE
}
# speaker: leon
储藏柜门被粗重铁链锁死，需要东侧防火梯的断线钳才能剪开。
-> DONE

=== rpd_p_act_ops_shortcut ===
{ has_flag("unlock.ops_window"):
    ~ set_flag("world.reveal_west_hallway_1f", true)
    # speaker: leon
    作战室北侧捷径窗门已经打通。
    # returnToMap: west_hallway_1f
    -> DONE
}
~ set_flag("unlock.ops_window", true)
~ set_flag("world.reveal_west_hallway_1f", true)
# flash: amber
# speaker: leon
从作战室内侧拨开生锈插销，窗门直通 1F 西侧走廊！以后往返西翼省了一大圈。
# returnToMap: west_hallway_1f
-> DONE

=== rpd_p_act_ops_to_rec ===
# speaker: leon
退回 1F 西侧接待处。
# returnToMap: reception_1f
-> DONE

=== rpd_p_act_west_ambush ===
{ has_flag("event.west_ambush_cleared"):
    # speaker: leon
    走廊的危机已经化解。
    -> DONE
}
# speaker: leon
一头腐烂的警员丧尸猛地从破碎窗框扑出！走廊狭窄，一瞬间你必须做出决断：
* { has_item("combat_knife", 1) and has_flag("status.knife_uses") } [反手拔出战斗小刀格挡脱身（消耗 1 点小刀耐久）]
    ~ add_flag("status.knife_uses", -1)
    ~ set_flag("event.west_ambush_cleared", true)
    # flash: amber
    # speaker: leon
    刀锋精准顶开丧尸下颚后顺势抽身，毫发无伤地摆脱纠缠！西侧走廊的几扇门道已经清晰。
    -> DONE
* [矮身硬冲过去（承受爪击掉血）]
    ~ damage_hp(35)
    ~ set_flag("event.west_ambush_cleared", true)
    # speaker: leon
    肩膀硬吃了一记重击后挣脱出来（-35 HP），西侧走廊总算畅通了。
    -> DONE

=== rpd_p_act_wh_to_office ===
~ set_flag("world.reveal_west_office", true)
# speaker: leon
推门前往 1F 西侧办公室。
# returnToMap: west_office
-> DONE

=== rpd_p_act_wh_to_sdr ===
~ set_flag("world.reveal_safety_deposit_room", true)
# speaker: leon
前往整排金属储物柜所在的 1F 保管室。
# returnToMap: safety_deposit_room
-> DONE

=== rpd_p_act_wh_to_dark ===
~ set_flag("world.reveal_dark_room_1f", true)
# speaker: leon
红灯笼罩的暗房安全屋就在尽头。
# returnToMap: dark_room_1f
-> DONE

=== rpd_p_act_wh_to_rec ===
# speaker: leon
南下返回 1F 西侧接待处。
# returnToMap: reception_1f
-> DONE

=== rpd_p_act_desk_left ===
{ has_flag("event.desk_left_open"):
    # speaker: leon
    左侧抽屉已经打开了。
    -> DONE
}
# puzzle: preset:desk_left
[PUZZLE]
-> DONE

=== rpd_p_act_desk_left_ok ===
~ set_flag("event.desk_left_open", true)
~ add_item("mag_extension", 1)
# flash: amber
# speaker: leon
拨正 N-E-D！左侧抽屉弹开，取得马蒂尔达手枪扩容弹匣。
-> DONE

=== rpd_p_act_desk_left_fail ===
# speaker: leon
密码不对——查阅档案册里的《新人报道指南》左侧座位图。
-> DONE

=== rpd_p_act_desk_right ===
{ has_flag("event.desk_right_open"):
    # speaker: leon
    右侧抽屉已经打开了。
    -> DONE
}
# puzzle: preset:desk_right
[PUZZLE]
-> DONE

=== rpd_p_act_desk_right_ok ===
~ set_flag("event.desk_right_open", true)
~ add_item("first_aid_spray", 1)
# flash: amber
# speaker: leon
拨正 M-R-G！右侧抽屉弹开，里面还放着一瓶急救喷雾。
-> DONE

=== rpd_p_act_desk_right_fail ===
# speaker: leon
密码不对——查阅档案册里的《新人报道指南》右侧座位图。
-> DONE

=== rpd_p_act_west_safe ===
{ has_flag("event.west_safe_open"):
    # speaker: leon
    办公室保险柜已经打开过了。
    -> DONE
}
# puzzle: preset:west_safe
[PUZZLE]
-> DONE

=== rpd_p_act_west_safe_ok ===
~ set_flag("event.west_safe_open", true)
~ add_item("hip_pouch", 1)
# flash: amber
# speaker: leon
左 9、右 15、左 7——转盘咔哒落锁！柜内取出一只皮革腰包。
-> DONE

=== rpd_p_act_west_safe_fail ===
# speaker: leon
保险柜转盘纹丝不动——去档案册看看《指挥室调拨备忘》。
-> DONE

=== rpd_p_act_spade_west_office ===
{ has_flag("unlock.spade_west_office"):
    # speaker: leon
    黑桃捷径门已打开，直接返回 1F 中央大厅。
    # returnToMap: main_hall_1f
    -> DONE
}
{ has_item("spade_key", 1):
    ~ set_flag("unlock.spade_west_office", true)
    ~ add_flag("phase.spade_doors", 1)
    # flash: amber
    # speaker: leon
    黑桃钥匙扭开西办公室捷径门！这下西翼与 1F 中央大厅彻底打通。
    # returnToMap: main_hall_1f
    -> DONE
}
# speaker: leon
门锁上刻着醒目的黑桃标志，需要 3F 储藏室的黑桃钥匙才能从任一侧打开。
-> DONE

=== rpd_p_act_wo_to_wh ===
# speaker: leon
离开西侧办公室回到 1F 西侧走廊。
# returnToMap: west_hallway_1f
-> DONE

=== rpd_p_act_sdr_note ===
{ has_flag("event.locker_note_taken"):
    # speaker: leon
    巡检表已在档案册中。
    -> DONE
}
~ set_flag("event.locker_note_taken", true)
~ unlock_file("file_locker_note")
# speaker: leon
台面上的《保管室与储物柜巡检表》记着各楼层储物柜编号，已收录进档案册（F）。
-> DONE

=== rpd_p_act_sdr_keypad ===
{ has_flag("event.sdr_locker_open"):
    # speaker: leon
    106 号补给柜已经打开。
    -> DONE
}
# puzzle: preset:sdr_keypad
[PUZZLE]
-> DONE

=== rpd_p_act_sdr_keypad_ok ===
~ set_flag("event.sdr_locker_open", true)
~ add_item("first_aid_spray", 1)
# flash: amber
# speaker: leon
输入 106——终端蜂鸣一声弹开 106 号金属柜，里面放着一瓶备用的急救喷雾。
-> DONE

=== rpd_p_act_sdr_keypad_fail ===
# speaker: leon
终端发出错误蜂鸣——2 与 3 键已缺失，查看《保管室与储物柜巡检表》确认有效编号。
-> DONE

=== rpd_p_act_sdr_to_wh ===
# speaker: leon
离开保管室回到 1F 西侧走廊。
# returnToMap: west_hallway_1f
-> DONE

=== rpd_p_act_dark_rest ===
{ has_flag("event.dark_rested"):
    # speaker: leon
    暗房安全屋的急救包已经用过了，外侧楼梯可通往 2F。
    -> DONE
}
~ set_flag("event.dark_rested", true)
~ heal_hp(25)
# speaker: leon
在安全屋的红灯下包扎好擦伤并稍作整备（恢复 +25 HP）。门外楼梯正通往 2F。
-> DONE

=== rpd_p_act_dark_to_2f ===
~ set_flag("world.reveal_shower_room_2f", true)
{ has_flag("event.gadget_taken"):
    ~ complete_objective("rpd_p_three_medallions", "obj_west_1f")
    ~ start_objective("rpd_p_three_medallions", "obj_upper_tools")
}
# speaker: leon
沿暗房外的西侧楼梯踏上二楼，蒸汽雾气从 2F 淋浴间走廊涌出。
# returnToMap: shower_room_2f
-> DONE

=== rpd_p_act_dark_to_wh ===
# speaker: leon
推门离开暗房安全屋，回到西侧走廊。
# returnToMap: west_hallway_1f
-> DONE
