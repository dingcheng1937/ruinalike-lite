=== rpd_p_init ===
~ start_quest("rpd_p_three_medallions")
# titleCard: 浣熊市警局 · 三徽章闭环 ;; 1998 · 暴雨夜 ;; 1F–3F 立体箱庭探索
# speaker: marvin
新人，警局彻底失控了。先去前台电脑看一眼监控画面——东侧走廊好像还有活人。
-> DONE

=== rpd_p_act_laptop ===
{ has_flag("event.laptop_seen"):
    # speaker: leon
    监控画面定格在东侧走廊，那名警员正拼命拍打警卫室的门。
    -> DONE
}
~ set_flag("event.laptop_seen", true)
# flash: blue
# speaker: leon
# mood: alert
雪花屏中传出求救信号——东侧警卫室里有一名受伤警员被困！
-> DONE

=== rpd_p_act_marvin ===
{ has_flag("event.marvin_knife"):
    # speaker: marvin
    用战斗小刀划开西侧电箱封条，想办法集齐三枚徽章打开女神像下的通道。
    -> DONE
}
{ has_flag("event.notebook_taken"):
    ~ set_flag("event.marvin_knife", true)
    ~ add_item("combat_knife", 1)
    ~ set_flag("status.knife_uses", 3)
    # flash: amber
    # speaker: marvin
    艾略特没能撑下来吗……拿着这把战斗小刀，去割开西侧电箱上的黄色封条。另外别忘了搜一下东侧办公室，也许能找到剪铁链的工具。
    -> DONE
}
# speaker: marvin
先去东侧确认艾略特的情况，带上警官线索回来找我。
-> DONE

=== rpd_p_act_hall_east ===
{ has_flag("unlock.east_shutter"):
    ~ set_flag("world.reveal_east_corridor_1f", true)
    # speaker: leon
    东侧 Keep Out 卷帘门已经开启。
    # returnToMap: east_corridor_1f
    -> DONE
}
{ not has_flag("event.laptop_seen"):
    # speaker: leon
    卷帘门后黑沉沉一片——先去前台看看监控电脑里的东侧状况再决定要不要钻进去。
    -> DONE
}
~ set_flag("unlock.east_shutter", true)
~ set_flag("world.reveal_east_corridor_1f", true)
# flash: amber
# speaker: leon
拉下红色拉杆，Keep Out 卷帘门升起半人高的缝隙——1F 东侧走廊出现在地图上。
# returnToMap: east_corridor_1f
-> DONE

=== rpd_p_act_hall_west ===
{ has_flag("unlock.west_shutter"):
    ~ set_flag("world.reveal_reception_1f", true)
    # speaker: leon
    西侧电箱卷帘门已经敞开，可前往接待处。
    # returnToMap: reception_1f
    -> DONE
}
{ has_item("combat_knife", 1):
    ~ set_flag("unlock.west_shutter", true)
    ~ set_flag("world.reveal_reception_1f", true)
    # flash: amber
    # speaker: leon
    用战斗小刀划开黄色封条拉下电闸，西侧卷帘门缓缓升起——1F 西侧接待处已显现。
    # returnToMap: reception_1f
    -> DONE
}
# speaker: leon
电箱拉杆缠着厚实的黄色封条，空手扯不开——先带笔记本回来找马文。
-> DONE

=== rpd_p_act_hall_to_2f ===
~ set_flag("world.reveal_main_hall_2f", true)
# speaker: leon
沿中央大厅宏伟的石阶上行，前往 2F 大厅二层。
# returnToMap: main_hall_2f
-> DONE

=== rpd_p_act_goddess ===
{ has_flag("event.secret_opened"):
    # speaker: leon
    三枚徽章已彻底解锁女神像地下通道！
    -> DONE
}
{ has_item("medallion_lion", 1) and has_item("medallion_unicorn", 1) and has_item("medallion_maiden", 1):
    ~ remove_item("medallion_lion", 1)
    ~ remove_item("medallion_unicorn", 1)
    ~ remove_item("medallion_maiden", 1)
    ~ set_flag("event.secret_opened", true)
    ~ complete_objective("rpd_p_three_medallions", "obj_medallions")
    ~ complete_objective("rpd_p_three_medallions", "obj_goddess_gate")
    ~ complete_quest("rpd_p_three_medallions")
    # flash: white
    # titleCard: 三徽章合拢 · 地下秘道开启 ;; 浣熊市警局 ;; 女神像基座缓缓移开
    # speaker: leon
    狮子、独角兽、少女——三枚金属徽章依次落槽！伴随着齿轮低鸣，女神像缓缓退至一侧，通往警局地下设施的秘密阶梯现出暖光。
    -> DONE
}
# speaker: leon
女神像基座留着三个圆形凹槽：狮子、独角兽与少女。必须集齐 2F 与 3F 的全部三枚徽章才能开启秘道。
-> DONE
