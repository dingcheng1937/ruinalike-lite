=== rpd_p_enter_east_corridor ===
{ has_flag("event.notebook_taken") and not has_flag("event.east_return_cleared"):
    # flash: red
    # speaker: claire
    # mood: alert
    玻璃碎裂声猛地炸响！两头腐烂的警员丧尸破窗拦在了回大厅的过道上——还没拿到防身武器，必须立刻脱身！
    * [紧贴墙根低身翻滚冲向卷帘门]
        ~ damage_hp(10)
        ~ set_flag("event.east_return_cleared", true)
        # speaker: claire
        # mood: injured
        惊险从尸群缝隙滚过，膝盖擦过碎玻璃渗出血丝（-10 HP）。得赶快回到中央大厅！
        -> DONE
    * [举肘硬撞开扑来的丧尸强行突围]
        ~ damage_hp(25)
        ~ set_flag("event.east_return_cleared", true)
        # speaker: claire
        # mood: injured
        肩膀结结实实挨了一记抓扯后奋力挣脱（-25 HP），卷帘门的微光就在前方！
        -> DONE
}
{ not has_flag("enter.east_corridor_seen"):
    ~ set_flag("enter.east_corridor_seen", true)
    # speaker: claire
    手电光柱扫过湿滑的瓷砖，空气里浮着血腥与焦糊味……旁边记者室的门虚掩着，尽头隐约传来沉闷拍门声。
    -> DONE
}
-> DONE

=== rpd_p_act_east_cabinet ===
{ has_flag("event.east_cabinet_moved"):
    # speaker: claire
    倒下的文件柜已经挪开，通道畅通。
    -> DONE
}
~ set_flag("event.east_cabinet_moved", true)
~ set_flag("world.reveal_restroom_1f", true)
~ set_flag("world.reveal_watchmans_room", true)
# speaker: claire
咬牙抵住沉重的铁柜用力推开！柜体擦过积水挪向墙边，后方的洗手间与警卫室通道显露出来。
-> DONE

=== rpd_p_act_east_blood_wall ===
# speaker: claire
墙面拖着一道长长的血手印。旁边通往东侧办公室的卷帘门黑着灯——电箱保险丝已经烧毁空置，外侧防火梯多半也被锁死了，目前只能从大厅西侧再想办法。
-> DONE

=== rpd_p_act_east_to_press ===
~ set_flag("world.reveal_press_room_1f", true)
# speaker: claire
推开半掩的木门，步入昏暗的 1F 记者室。
# returnToMap: press_room_1f
-> DONE

=== rpd_p_act_east_to_restroom ===
~ set_flag("world.reveal_restroom_1f", true)
# speaker: claire
顺着滴水声推开 1F 洗手间的门。
# returnToMap: restroom_1f
-> DONE

=== rpd_p_act_east_to_watchman ===
~ set_flag("world.reveal_watchmans_room", true)
# speaker: claire
呼救声就在门后！赶紧进入 1F 警卫室。
# returnToMap: watchmans_room
-> DONE

=== rpd_p_act_east_to_hall ===
# speaker: claire
弯腰钻回 Keep Out 卷帘门，返回 1F 中央大厅。
# returnToMap: main_hall_1f
-> DONE

=== rpd_p_enter_press_room ===
{ not has_flag("enter.press_room_seen"):
    ~ set_flag("enter.press_room_seen", true)
    # speaker: claire
    混乱中打翻的摄影三脚架横在地上，收音机沙沙作响，仿佛灾难就在几小时前突然降临。
    -> DONE
}
-> DONE

=== rpd_p_act_press_radio ===
# speaker: claire
无线电只剩断断续续的紧急疏散广播：“……全员撤向市政……禁止靠近警局外围……”随后便陷入一片刺耳电流声。
-> DONE

=== rpd_p_act_press_podium ===
# speaker: claire
讲台边缘留着记事本残页：“9 月 28 日，保护伞与市政腐败案的新闻发布会无限期推迟……”看来整个浣熊市早已病入膏肓。
-> DONE

=== rpd_p_act_press_back ===
# speaker: claire
合上记者室木门，退回 1F 东侧走廊。
# returnToMap: east_corridor_1f
-> DONE

=== rpd_p_enter_restroom ===
{ not has_flag("enter.restroom_seen"):
    ~ set_flag("enter.restroom_seen", true)
    # speaker: claire
    手电光掠过碎裂的镜面，水龙头一滴一滴砸进积水，衬得整条东翼更加阴森。
    -> DONE
}
-> DONE

=== rpd_p_act_restroom_spray ===
{ has_flag("event.restroom_spray_taken"):
    # speaker: claire
    马桶水箱上已经空了。
    -> DONE
}
~ set_flag("event.restroom_spray_taken", true)
~ add_item("first_aid_spray", 1)
# flash: amber
# speaker: claire
从隔间水箱上拿走了一瓶未开封的【急救喷雾】！这在危机四伏的警局里相当珍贵。
-> DONE

=== rpd_p_act_restroom_mirror ===
# speaker: claire
破碎的玻璃镜映出自己沾着雨水的脸——连克里斯以前值班待过的地方也变成了噩梦。
-> DONE

=== rpd_p_act_restroom_back ===
# speaker: claire
走出洗手间回到 1F 东侧走廊。
# returnToMap: east_corridor_1f
-> DONE

=== rpd_p_enter_watchman ===
{ not has_flag("enter.watchman_seen"):
    ~ set_flag("enter.watchman_seen", true)
    # speaker: claire
    # mood: alert
    半人高的卷帘门卡死在地上，门缝后一只带血的手正死死拽着笔记本——“坚持住！”
    -> DONE
}
-> DONE

=== rpd_p_act_elliot ===
{ has_flag("event.notebook_taken"):
    # speaker: claire
    卷帘门已经彻底坠落封死，《警官笔记本》也已妥善收好。
    -> DONE
}
~ set_flag("event.notebook_taken", true)
~ unlock_file("file_officer_notebook")
~ complete_objective("rpd_p_claire_1f", "obj_east_rescue")
~ start_objective("rpd_p_claire_1f", "obj_marvin_knife")
# closeup: img/closeups/elliot_shutter.jpg ;; 半落染血卷帘门缝下沾血的《警官笔记本》
# flash: red
# speaker: elliot
# mood: alert
别进来……太迟了……拿好这本笔记……三座雕像的线索全在里面……快逃！
# speaker: claire
# mood: alert
艾略特的手突然被门内黑影拖了回去，火舌般的血迹溅在卷帘门上！你颤抖着抢下《警官笔记本》收录进档案册（F），必须立刻冲回东侧走廊！
-> DONE

=== rpd_p_act_watchman_cctv ===
# speaker: claire
碎裂的监视器屏幕里，东翼外侧与二楼走廊几乎全被黑影占据。
-> DONE

=== rpd_p_act_watchman_to_east ===
# speaker: claire
深吸一口气转身冲出警卫室，退回 1F 东侧走廊！
# returnToMap: east_corridor_1f
-> DONE
