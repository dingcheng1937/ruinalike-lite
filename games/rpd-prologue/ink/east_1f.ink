=== rpd_p_enter_east_corridor ===
{ has_flag("event.notebook_taken") and not has_flag("event.east_return_cleared"):
    ~ set_flag("event.east_return_cleared", true)
    # closeup: img/closeups/east_corridor_ambush.jpg ;; 停电刹那侧门涌出晃动的丧尸身影
    # shake: heavy
    # flash: red
    # speaker: claire
    # mood: alert
    走廊头顶的日光灯骤然灭掉半排，木门碎裂声炸响在积水走廊——几道扭曲的身影拖着脚步从侧间逼近！
    # beat: 压低身形准备突围
    # closeup: img/closeups/east_corridor_return.jpg ;; 走廊前后受阻，必须抓住照明频闪空隙冲向大厅卷帘门
    # speaker: claire
    # mood: alert
    手电光在积水上剧烈晃动！前方卷帘门缝只剩几步之遥，克莱尔立刻做出决断：
    * [踢翻路旁手推车借掩体冲向卷帘门]
        # shake: light
        # speaker: claire
        # mood: alert
        金属推车哗啦滑向尸群挡住正面扑咬，克莱尔趁灯管重新闪亮的瞬间俯身猛冲到 Keep Out 卷帘门前！
        -> DONE
    * [屏息贴近左侧墙角暗影绕开破窗]
        # speaker: claire
        # mood: alert
        贴着潮湿瓷砖借手推车阴影悄然滑过，赶在丧尸合围前一步冲到了大厅卷帘门下！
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
# shake: light
# speaker: claire
咬牙抵住沉重的铁柜用力推开！柜体擦过积水挪向墙边，后方的洗手间与警卫室通道显露出来。
-> DONE

=== rpd_p_act_east_flashlight ===
# speaker: claire
积水倒映着走廊门框的暗影，散落的杂物和木板碎屑说明不久前曾有人在此拼死突围。
-> DONE

=== rpd_p_act_east_blood_wall ===
# speaker: claire
墙面拖着一道长长的血手印。旁边通往中央大厅的备用电子卷帘门旁是个空荡荡的保险丝盒——少了主保险丝没法通电升起，只能暂先从西翼另寻路径绕回或上楼。
-> DONE

=== rpd_p_act_east_office_chain ===
# speaker: claire
东侧办公室的双开玻璃门把手被粗重铁链死死缠住，锁芯早已锈死。透过毛玻璃隐约能看见办公桌与配电箱轮廓——以后要是能找到重型断线钳，一定得回来剪开它。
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
{ has_flag("event.press_draft_taken"):
    # speaker: claire
    讲台上的未发急稿已收录进档案册，地面倒地的记者早已没有气息。
    -> DONE
}
~ set_flag("event.press_draft_taken", true)
~ unlock_file("file_press_draft")
# speaker: claire
讲台边缘压着记者来不及发出的手写残页：“9 月 28 日，保护伞与市政腐败案的新闻发布会无限期推迟……”已将《浣熊市日报未发急稿》收录进档案册（F）。
-> DONE

=== rpd_p_act_press_camera ===
# speaker: claire
墙边照明电闸旁堆满记者遗落的闪光灯与采访箱，看来撤离信号响起时大家甚至来不及收拾器材。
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

=== rpd_p_act_restroom_stall ===
{ has_flag("event.restroom_stall_checked"):
    # speaker: claire
    尽头隔间门依旧从里面反锁着，门缝下的血水早已不再流动。
    -> DONE
}
~ set_flag("event.restroom_stall_checked", true)
# shake: light
# speaker: claire
# mood: alert
手指刚搭上门把手，门内忽然传来一声沉闷撞击！克莱尔猛地后退半步屏住呼吸——好在老旧门栓还死死卡着。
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
    半人高的防火卷帘门卡死在地上，门缝后一只带血的手正死死拽着笔记本——“坚持住！”
    -> DONE
}
-> DONE

=== rpd_p_act_elliot ===
{ has_flag("event.notebook_taken"):
    # speaker: claire
    卷帘门已经彻底坠落封死，《警官笔记本》也已妥善收好。
    -> DONE
}
# closeup: img/closeups/elliot_shutter.jpg ;; 半落染血卷帘门缝下沾血的《警官笔记本》与求救手腕
# speaker: elliot
# mood: alert
……别进来……门后全是它们……快帮我把门拉起来……！
* [双手抓住卷帘门边缘拼命往外拉艾略特]
    ~ set_flag("event.notebook_taken", true)
    ~ unlock_file("file_officer_notebook")
    ~ complete_objective("rpd_p_claire_1f", "obj_east_rescue")
    ~ start_objective("rpd_p_claire_1f", "obj_marvin_knife")
    # closeup: img/closeups/elliot_notebook_pages.jpg ;; 艾略特拼死塞出的《警官笔记本》手绘三徽章通道图
    # speaker: elliot
    # mood: alert
    来不及了……拿好这本笔记……三座雕像的秘密全画在里面……快逃！
    # beat: 死死拽住他的手臂
    # closeup: img/closeups/elliot_shutter_closed.jpg ;; 门后黑影猛扑拽回艾略特，防火门重重砸落
    # shake: heavy
    # flash: red
    # speaker: claire
    # mood: alert
    黑影从暗处猛然扑出将艾略特拖回门后，厚重的防火闸门轰然砸死！克莱尔攥紧染血的《警官笔记本》（已收录至档案册 F），必须立刻冲回大厅！
    -> DONE

=== rpd_p_act_watchman_radio ===
{ has_flag("event.watchman_log_taken"):
    # speaker: claire
    值班桌上的步话机只剩沙沙静电声，《东翼巡逻异常记录》已经收录。
    -> DONE
}
~ set_flag("event.watchman_log_taken", true)
~ unlock_file("file_watchman_log")
# flash: blue
# speaker: claire
值班台灯下压着艾略特写了一半的《东翼巡逻异常记录》，步话机指示灯已经熄灭——已收录进档案册（F）。
-> DONE

=== rpd_p_act_watchman_cctv ===
# speaker: claire
墙面告示板贴着紧急戒严通告，东翼外侧与二楼走廊几乎全被黑影占据。
-> DONE

=== rpd_p_act_watchman_to_east ===
# speaker: claire
深吸一口气转身冲出警卫室，退回 1F 东侧走廊！
# returnToMap: east_corridor_1f
-> DONE
