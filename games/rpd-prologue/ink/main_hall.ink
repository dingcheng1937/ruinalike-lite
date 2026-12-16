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
    # closeup: img/closeups/marvin_crawl_danger.jpg ;; 卷帘门缝外丧尸扑咬千钧一发
    # shake: heavy
    # flash: red
    # speaker: claire
    # mood: alert
    “快过来！”克莱尔刚钻出半截身子，身后一只丧尸便猛扑过来撕扯门缝！
    # beat: 抓住伸来的手臂
    # closeup: img/closeups/marvin_rescue_shutter.jpg ;; 马文猛然拉住克莱尔并砸落铁闸
    # flash: amber
    # shake: heavy
    # speaker: marvin
    # mood: injured
    一双厚实的手猛地将克莱尔拖进大厅，紧接着铁闸卷帘门轰然砸落，将门外晃动的尸影死死挡在东翼！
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
    # closeup: img/closeups/laptop_cctv.jpg ;; 前台监控雪花屏：东翼警卫室卷帘门下求救的警员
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
    # closeup: img/closeups/marvin_talking.jpg ;; 靠在服务台沙发旁喘息的马文警长
    # speaker: marvin
    用小刀划开西侧电箱封条吧，克莱尔。这栋大楼以前是美术馆，三座雕像的秘密就在你手里那本笔记上。
    + [追问哥哥克里斯是否曾回过警局]
        # speaker: claire
        马文警长，你最近真的见过我哥哥克里斯吗？
        # speaker: marvin
        # mood: injured
        ……克里斯几周前就已经休假去了欧洲，没再回过局里。不过二楼 S.T.A.R.S. 办公室还留着他的私人物品，先活下去再上去查吧。
        -> DONE
    + [先去处理西侧电箱]
        -> DONE
}
{ has_flag("event.notebook_taken"):
    # closeup: img/closeups/marvin_talking.jpg ;; 马文紧盯着手里的记录望向克莱尔
    # speaker: marvin
    # mood: injured
    克莱尔，你没事吧？刚才东侧那阵动静……艾略特怎么样了？
    * [汇报艾略特的不幸，接过防身武器]
        ~ set_flag("event.marvin_knife", true)
        ~ add_item("combat_knife", 1)
        ~ complete_objective("rpd_p_claire_1f", "obj_marvin_knife")
        ~ start_objective("rpd_p_claire_1f", "obj_west_ops")
        # closeup: img/closeups/combat_knife_inspect.jpg ;; 马文交付的制式战斗小刀
        # flash: amber
        # speaker: marvin
        # mood: injured
        艾略特最终还是没能撑住吗……拿好这把战斗小刀。用它割开西侧卷帘门电箱上的黄色胶带，设法查清西翼和二楼的出路。
        # beat: 接过战斗小刀并询问克里斯
        # closeup: img/closeups/marvin_talking.jpg ;; 马文神色凝重地望向克莱尔
        # speaker: claire
        谢谢你，马文警长。对了——你刚才问我是谁的妹妹，你认识我哥哥克里斯？
        # speaker: marvin
        克里斯几周前就动身去欧洲休假了，没有留在这里……先撑过今晚吧，二楼 S.T.A.R.S. 办公室也许还留着他的线索。
        -> DONE
    + [先追问警局今晚究竟发生了什么]
        # speaker: marvin
        # mood: injured
        从昨天傍晚起无线电就彻底失控了，咬伤和恐慌在一夜之间吞掉了大半个分局……先把艾略特带出的东西交给我看看吧。
        -> rpd_p_act_marvin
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

=== rpd_p_act_hall_itembox ===
{ has_flag("event.hall_duty_log_taken"):
    # speaker: claire
    道具箱旁的大厅值班交接单已经收录进档案册，上面记着克里斯几周前已休假离市。
    -> DONE
}
~ set_flag("event.hall_duty_log_taken", true)
~ unlock_file("file_hall_duty_log")
# flash: blue
# speaker: claire
道具箱旁压着一张《大厅前台值班交接单》，上面写着“克里斯·雷德菲尔德数周前已休假赴欧”……哥哥到底在隐瞒什么？先收录进档案册（F）。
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

=== rpd_p_act_hall_upper_stairs ===
# speaker: claire
抬头望向大厅二层回廊，石栏杆阴影里立着一座青铜狮子雕像——等一楼情势明朗，就得上去查看。
-> DONE

=== rpd_p_act_hall_front_gate ===
# speaker: claire
厚重的铜大门外雨幕如注，废弃警车与游荡的尸影彻底封死了正门退路……只能往警局深处寻找离开这里的通道。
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
