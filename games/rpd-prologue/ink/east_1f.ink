=== rpd_p_act_east_cabinet ===
{ has_flag("event.east_cabinet_moved"):
    # speaker: leon
    倒柜已经推开，通道畅通。
    -> DONE
}
~ set_flag("event.east_cabinet_moved", true)
# speaker: leon
咬牙抵住沉重的铁柜用力一推，柜体擦地挪开，露出通往警卫室与东侧办公室的走廊。
-> DONE

=== rpd_p_act_east_to_watchman ===
~ set_flag("world.reveal_watchmans_room", true)
# speaker: leon
防火门下不断传来呼救，赶紧进入警卫室！
# returnToMap: watchmans_room
-> DONE

=== rpd_p_act_east_to_office ===
~ set_flag("world.reveal_east_office_1f", true)
# speaker: leon
木门通向东侧办公室，里面似乎还透着一线微弱灯光。
# returnToMap: east_office_1f
-> DONE

=== rpd_p_act_east_to_hall ===
# speaker: leon
钻回 Keep Out 卷帘门，回到中央大厅。
# returnToMap: main_hall_1f
-> DONE

=== rpd_p_act_elliot ===
{ has_flag("event.notebook_taken"):
    # speaker: leon
    防火门已经死死压下，笔记本已收到档案册中。
    -> DONE
}
~ set_flag("event.notebook_taken", true)
~ unlock_file("file_officer_notebook")
~ complete_objective("rpd_p_three_medallions", "obj_east_notebook")
~ start_objective("rpd_p_three_medallions", "obj_knife_cutters")
# flash: white
# speaker: elliot
别过来……拿着这本笔记，上面记着大厅三座雕像的图样……快逃！
# speaker: leon
防火卷帘门猛地砸下，黑影顺着天花板扑来！你在千钧一发之际抢下《警官笔记本》，迎面撞上扑来的丧尸——
* [侧身翻滚擦肩闪避]
    ~ damage_hp(15)
    # speaker: leon
    惊险闪身避开啃咬，手臂还是被碎玻璃划出一道血口（-15 HP）。《警官笔记本》已收录到档案册（快捷键 F）。
    -> DONE
* [硬扛撞击夺路推开]
    ~ damage_hp(30)
    # speaker: leon
    用肩膀硬撞开扑击冲出重围，胸口一阵闷痛（-30 HP）。好在《警官笔记本》完好收录至档案册（快捷键 F）。
    -> DONE

=== rpd_p_act_watchman_to_east ===
# speaker: leon
冲出警卫室退回 1F 东侧走廊。
# returnToMap: east_corridor_1f
-> DONE

=== rpd_p_act_east_spray ===
{ has_flag("event.east_spray_taken"):
    # speaker: leon
    桌角已经没有急救物资了。
    -> DONE
}
~ set_flag("event.east_spray_taken", true)
~ add_item("first_aid_spray", 1)
# speaker: leon
在东侧办公室桌角找到一瓶便携急救喷雾。
-> DONE

=== rpd_p_act_east_to_fire ===
~ set_flag("world.reveal_east_fire_escape", true)
# speaker: leon
推开安全门，踏上雨夜里的东侧防火梯平台。
# returnToMap: east_fire_escape
-> DONE

=== rpd_p_act_east_office_back ===
# speaker: leon
离开东侧办公室回到东侧走廊。
# returnToMap: east_corridor_1f
-> DONE

=== rpd_p_act_bolt_cutters ===
{ has_flag("event.cutters_taken"):
    # speaker: leon
    防火梯工具箱旁已经搜查过了。
    -> DONE
}
~ set_flag("event.cutters_taken", true)
~ add_item("bolt_cutters", 1)
{ has_flag("event.marvin_knife"):
    ~ complete_objective("rpd_p_three_medallions", "obj_knife_cutters")
    ~ start_objective("rpd_p_three_medallions", "obj_west_1f")
}
# flash: amber
# speaker: leon
从防火梯工具箱旁拿起一把重型断线钳！这下作战室铁链门也能剪断了。
-> DONE

=== rpd_p_act_fire_to_office ===
# speaker: leon
退回 1F 东侧办公室避雨。
# returnToMap: east_office_1f
-> DONE
