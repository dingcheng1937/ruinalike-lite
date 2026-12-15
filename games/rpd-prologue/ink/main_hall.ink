=== rpd_p_init ===
~ start_quest("rpd_p_claire_1f")
# titleCard: 浣熊市警局 1F · 克莱尔表关 ;; 1998 · 暴雨夜 ;; 寻找哥哥克里斯与一线生机
# speaker: claire
暴雨顺着警局铜门缝隙灌进门厅……整个中央大厅空无一人，只有高窗外的闪电与前台电脑屏的冷光在交替闪烁。
# speaker: claire
克里斯的线索应该就在警局里。先去前台那台还亮着的电脑看看吧。
-> DONE

=== rpd_p_enter_main_hall ===
{ has_flag("event.notebook_taken") and not has_flag("event.marvin_rescued"):
    ~ set_flag("event.marvin_rescued", true)
    # flash: amber
    # speaker: marvin
    # mood: injured
    “快过来！”一只强壮的手猛地把克莱尔拉进大厅，紧接着铁闸卷帘门轰然砸落，将门外晃动的尸影死死挡在东翼！
    # speaker: claire
    谢谢你救了我……刚才东侧警卫室有位叫艾略特的警员……
    # speaker: marvin
    先喘口气，小姐。到服务台这边来，我叫马文·布拉纳。
    -> DONE
}
{ not has_flag("enter.main_hall_seen"):
    ~ set_flag("enter.main_hall_seen", true)
    # speaker: claire
    高耸的哥特穹顶下静得可怕，唯有雨点打在彩窗上的闷响。先去看看前台监控电脑吧。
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
    ~ complete_objective("rpd_p_claire_1f", "obj_marvin_knife")
    ~ start_objective("rpd_p_claire_1f", "obj_west_ops")
    # flash: amber
    # speaker: marvin
    # mood: injured
    艾略特最终还是没能撑住吗……拿好这把战斗小刀。用它割开西侧卷帘门电箱上的黄色胶带，设法查清西翼和二楼的出路。
    # speaker: claire
    谢谢你，马文警长。撑住，我一定会找到出去的方法——还有我哥哥的下落。
    -> DONE
}
# speaker: marvin
先去东侧确认监控里那名警员的情况，有消息立刻回来找我。
-> DONE

=== rpd_p_act_hall_typewriter ===
# speaker: claire
服务台角落放着一台尚能使用的机械打字机，色带依然湿润。
+ [在打字机上记录当前进度]
    # openSave
    -> DONE
+ [暂时离开]
    -> DONE

=== rpd_p_act_hall_spade_door ===
# speaker: claire
大厅西墙的木门锁孔刻着醒目的黑桃记号，门后正是 1F 西侧办公室——得去楼上找到黑桃钥匙才能打开这条捷径。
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
    # speaker: claire
    电箱控制盒缠着厚实的黄色封条，正好可以用马文交给我的战斗小刀划开。
    * [使用【战斗小刀】划开黄色胶带并拉下电闸]
        ~ set_flag("unlock.west_shutter", true)
        ~ set_flag("world.reveal_reception_1f", true)
        # flash: amber
        # speaker: claire
        刀锋干脆利落地割开封条，推上电闸后西侧卷帘门缓缓升起——1F 西侧接待处已显现在地图上。
        # returnToMap: reception_1f
        -> DONE
    + [先留在大厅]
        -> DONE
}
# speaker: claire
电箱拉杆被厚实的黄色胶带死死缠住，徒手撕不开——先去东翼查探监控里的求救信号，再想办法找工具。
-> DONE
