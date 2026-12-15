=== rpd_p_init ===
~ start_quest("rpd_p_claire_1f")
# titleCard: 浣熊市警局 1F · 克莱尔表关 ;; 1998 · 暴雨夜 ;; 寻找哥哥克里斯与一线生机
# speaker: marvin
小姐，整个警局已经彻底失控了！先去前台看一眼监控电脑——东侧走廊好像还有名活着的警员。
# speaker: claire
我叫克莱尔，我是来找哥哥克里斯的……明白，我先看看东翼是什么情况！
-> DONE

=== rpd_p_enter_main_hall ===
{ has_flag("event.notebook_taken") and not has_flag("event.marvin_knife") and not has_flag("enter.main_hall_knife_hint"):
    ~ set_flag("enter.main_hall_knife_hint", true)
    # flash: amber
    # speaker: marvin
    抓紧我的手钻过来！卷帘门落下的瞬间，马文替你挡住扑出的黑影——快来服务台这边！
    -> DONE
}
{ not has_flag("enter.main_hall_seen"):
    ~ set_flag("enter.main_hall_seen", true)
    # speaker: claire
    高耸的哥特穹顶下空无一人，唯有雨点打在彩窗上的闷响。先去看看前台监控电脑吧。
    -> DONE
}
-> DONE

=== rpd_p_act_laptop ===
{ has_flag("event.laptop_seen"):
    # speaker: claire
    监控画面定格在东侧走廊，那名警员正拼命拍打警卫室的卷帘门。
    -> DONE
}
~ set_flag("event.laptop_seen", true)
# closeup: img/closeups/laptop_cctv.jpg ;; 前台监控雪花屏：东翼警卫室卷帘门下求救的警员
# flash: blue
# speaker: claire
# mood: alert
雪花屏闪出微弱影像——东侧警卫室有警员被困在卷帘门下！得马上过去拉他出来。
-> DONE

=== rpd_p_act_marvin ===
{ has_flag("event.marvin_knife"):
    # speaker: marvin
    用小刀划开西侧电箱封条吧，克莱尔。这栋大楼以前是美术馆，三座雕像的秘密就在你手里那本笔记上。
    -> DONE
}
{ has_flag("event.notebook_taken"):
    ~ set_flag("event.marvin_knife", true)
    ~ add_item("combat_knife", 1)
    ~ set_flag("status.knife_uses", 3)
    ~ complete_objective("rpd_p_claire_1f", "obj_marvin_knife")
    ~ start_objective("rpd_p_claire_1f", "obj_west_ops")
    # flash: amber
    # speaker: marvin
    # mood: injured
    艾略特最终还是没能撑住吗……拿着这把战斗小刀防身。去割开西侧电箱上的黄色胶带，设法查清西翼和二楼的出路。
    # speaker: claire
    谢谢你，马文警长。撑住，我一定会找到出去的方法——还有我哥哥的下落。
    -> DONE
}
# speaker: marvin
先去东侧确认监控里那名警员的情况，有消息立刻回来找我。
-> DONE

=== rpd_p_act_goddess ===
# closeup: img/closeups/goddess_base.jpg ;; 女神像石质底座：三枚空置的狮子、独角兽与少女徽章凹槽
# speaker: claire
基座上刻着三个空白凹槽：狮子、独角兽与少女。现在一枚徽章都还没有着落，只能先记下这座雕像。
-> DONE

=== rpd_p_act_hall_plaque ===
# speaker: claire
铜牌写着这座建筑原为浣熊市美术馆，1969 年改建为警察局。怪不得大厅摆着这么奇特的机械雕像。
-> DONE

=== rpd_p_act_hall_east ===
{ has_flag("unlock.east_shutter"):
    ~ set_flag("world.reveal_east_corridor_1f", true)
    # speaker: claire
    东侧 Keep Out 卷帘门已经敞开。
    # returnToMap: east_corridor_1f
    -> DONE
}
{ not has_flag("event.laptop_seen"):
    # speaker: claire
    卷帘门后漆黑一片，不知道里面发生了什么——先去前台查看监控电脑再决定。
    -> DONE
}
~ set_flag("unlock.east_shutter", true)
~ set_flag("world.reveal_east_corridor_1f", true)
# flash: amber
# speaker: claire
拉下红色拉杆，Keep Out 卷帘门轰隆升起半人高的缝隙——通往 1F 东侧走廊的路打开了。
# returnToMap: east_corridor_1f
-> DONE

=== rpd_p_act_hall_west ===
{ has_flag("unlock.west_shutter"):
    ~ set_flag("world.reveal_reception_1f", true)
    # speaker: claire
    西侧电箱卷帘门已经敞开，可前往接待处。
    # returnToMap: reception_1f
    -> DONE
}
{ has_item("combat_knife", 1):
    ~ set_flag("unlock.west_shutter", true)
    ~ set_flag("world.reveal_reception_1f", true)
    # flash: amber
    # speaker: claire
    用战斗小刀利落地划开黄色封条并拉下电闸，西侧卷帘门缓缓升起——1F 西侧接待处已显现在地图上。
    # returnToMap: reception_1f
    -> DONE
}
# speaker: claire
电箱拉杆被厚实的黄色胶带死死缠住，徒手撕不开——先去东翼拿回线索找马文要一把趁手的工具。
-> DONE
