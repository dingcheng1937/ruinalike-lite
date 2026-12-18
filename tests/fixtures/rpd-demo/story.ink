EXTERNAL has_flag(path)
EXTERNAL set_flag(path, val)
EXTERNAL add_flag(path, delta)
EXTERNAL has_item(id, count)
EXTERNAL add_item(id, count)
EXTERNAL remove_item(id, count)
EXTERNAL start_quest(id)
EXTERNAL start_objective(questId, objId)
EXTERNAL complete_objective(questId, objId)
EXTERNAL complete_quest(id)

=== rpd_d_init ===
~ start_quest("rpd_demo_escape")
# titleCard: 浣熊市警局 ;; 1998 · 暴雨夜 ;; RPD 初期 30 分钟
# speaker: marvin
新人，这里现在是你的辖区了。先去前台电脑看看监控——东侧走廊有警员在呼救。
-> DONE

// --- 1F 中央大厅 ---

=== rpd_d_act_laptop ===
{ has_flag("event.rpd_d_laptop_seen"):
    # speaker: leon
    监控画面定格在东侧走廊：一名警员正把防火门顶住，朝镜头拼命挥手。
    -> DONE
}
~ set_flag("event.rpd_d_laptop_seen", true)
~ complete_objective("rpd_demo_escape", "rpd_d_obj_laptop")
~ start_objective("rpd_demo_escape", "rpd_d_obj_notebook")
# flash: blue
# shake: light
# speaker: leon
笔记本屏幕雪花闪烁，最后一格监控里，东侧走廊的警员被什么东西逼到了防火门前——他还在喊人。画面猛地一抖，人影从镜头边缘闪过。
-> DONE

=== rpd_d_act_goddess ===
{ has_flag("event.rpd_d_notebook"):
    # speaker: leon
    女神像底座并排三个凹槽：狮子、独角兽、少女。笔记本上画着对应的三道谜题，但现在还不是解谜的时候。
    -> DONE
}
# speaker: leon
女神像的大理石底座留着三个空凹槽，形状像某种徽章的轮廓。先去找警局里的人问问。
-> DONE

=== rpd_d_act_marvin ===
{ has_flag("event.rpd_d_marvin_knife"):
    # speaker: marvin
    西侧电箱上的胶带还缠着吗？划开它就能进接待区了。
    -> DONE
}
{ has_flag("event.rpd_d_notebook"):
    ~ set_flag("event.rpd_d_marvin_knife", true)
    ~ add_item("re2_combat_knife", 1)
    ~ add_flag("phase.rpd_d_chapter", 1)
    # flash: amber
    # speaker: marvin
    你从东侧活着回来了……艾略特撑不住了。拿着这把战斗小刀，把西侧电箱上的黄色胶带划开，别一个人硬闯。
    -> DONE
}
# speaker: marvin
先去东侧走廊看看那名呼救的警员，回来我再告诉你下一步。
-> DONE

=== rpd_d_act_east_lever ===
{ has_flag("unlock.rpd_d_east_shutter"):
    ~ set_flag("world.rpd_d_reveal_east_hall", true)
    # speaker: leon
    Keep Out 卷帘门已经抬起，平面图上的东侧走廊已经标出。
    # returnToMap: rpd_d_east_hall
    -> DONE
}
{ not has_flag("event.rpd_d_laptop_seen"):
    # speaker: leon
    Keep Out 卷帘门后黑漆漆一片。先去前台看看那台闪着红光的笔记本电脑，确认里面的监控情况再拉闸。
    -> DONE
}
~ set_flag("unlock.rpd_d_east_shutter", true)
~ set_flag("world.rpd_d_reveal_east_hall", true)
# flash: amber
# shake: heavy
# speaker: leon
红色开关咔哒落下，Keep Out 卷帘门带着刺耳的金属摩擦声升起半人高的缝隙——东侧走廊出现在地图上。
# returnToMap: rpd_d_east_hall
-> DONE

=== rpd_d_act_west_shutter ===
{ has_flag("unlock.rpd_d_shutter"):
    ~ set_flag("world.rpd_d_reveal_reception", true)
    # speaker: leon
    西侧卷帘门已经敞开，退回平面图即可直接踏入西侧接待区。
    # returnToMap: rpd_d_reception
    -> DONE
}
{ has_item("re2_combat_knife", 1):
    ~ set_flag("unlock.rpd_d_shutter", true)
    ~ set_flag("world.rpd_d_reveal_reception", true)
    ~ complete_objective("rpd_demo_escape", "rpd_d_obj_shutter")
    ~ start_objective("rpd_demo_escape", "rpd_d_obj_map")
    # flash: amber
    # shake: light
    # speaker: leon
    用战斗小刀划开黄色胶带、拉下电箱开关——西侧卷帘门在一阵震颤中缓缓升起，接待区的轮廓出现在平面图上。
    # returnToMap: rpd_d_reception
    -> DONE
}
# speaker: leon
沉重的电箱开关被黄色胶带缠死，空手拉不动。先去找服务台旁的马文。
-> DONE

// --- 1F 东侧走廊 ---

=== rpd_d_act_cabinet ===
{ has_flag("event.rpd_d_cabinet_moved"):
    # speaker: leon
    倒柜已经推开，通道畅通。
    -> DONE
}
~ set_flag("event.rpd_d_cabinet_moved", true)
# shake: light
# speaker: leon
双手抵住柜底用力一推，文件柜擦着地面挪开，背后传来一声闷响——走廊深处露出通往记者室与女厕的岔路。
-> DONE

=== rpd_d_act_press ===
{ has_flag("event.rpd_d_press_seen"):
    # speaker: leon
    记者室的桌上只剩几张被雨水泡透的稿纸。
    -> DONE
}
~ set_flag("event.rpd_d_press_seen", true)
~ add_item("re2_handgun_ammo", 1)
# speaker: leon
记者室里散落着手枪弹药与摔碎的相机，来这里的人显然走得非常匆忙。
-> DONE

=== rpd_d_act_east_aid ===
{ has_flag("event.rpd_d_east_aid"):
    # speaker: leon
    女厕隔间里已经空了。
    -> DONE
}
~ set_flag("event.rpd_d_east_aid", true)
~ add_item("re2_first_aid", 1)
# speaker: leon
中间隔间的门虚掩着，里面放着一瓶急救喷雾——收好，前面还有丧尸。
-> DONE

=== rpd_d_act_watchman_door ===
~ set_flag("world.rpd_d_reveal_watchman", true)
# speaker: leon
防火门下传来虚弱的呼救声，推开门就是警卫室。
# returnToMap: rpd_d_watchman
-> DONE

=== rpd_d_act_east_to_hall ===
# speaker: leon
钻回 Keep Out 卷帘门，中央大厅就在另一侧。
# returnToMap: rpd_d_main_hall
-> DONE

// --- 警卫室 ---

=== rpd_d_act_elliot ===
{ has_flag("event.rpd_d_notebook"):
    # speaker: leon
    防火门已经彻底合死，艾略特手中的笔记本已经在我们手里了。
    -> DONE
}
~ set_flag("event.rpd_d_notebook", true)
~ add_item("re2_officer_notebook", 1)
~ add_flag("phase.rpd_d_chapter", 1)
~ complete_objective("rpd_demo_escape", "rpd_d_obj_notebook")
~ start_objective("rpd_demo_escape", "rpd_d_obj_shutter")
# flash: red
# shake: heavy
# speaker: elliot
别过来……走开！这本笔记本……带给外面的人……
# speaker: leon
你拼命拽住艾略特的手臂试图将他拉出，门后猛扑而来的黑影却把防火卷帘门压得死死——金属门框在撞击中剧烈震颤，门闭合前，你只抢下了那本沾血的警官笔记本。
-> DONE

=== rpd_d_act_watchman_back ===
# shake: heavy
# speaker: leon
从破门而出的丧尸群中冲回东侧走廊，防火门在身后轰然合拢，撞得整条走廊都在震。
# returnToMap: rpd_d_east_hall
-> DONE

// --- 1F 西侧接待区 ---

=== rpd_d_act_rec_aid ===
{ has_flag("event.rpd_d_rec_aid"):
    # speaker: leon
    长椅上的补给已经收走。
    -> DONE
}
~ set_flag("event.rpd_d_rec_aid", true)
~ add_item("re2_first_aid", 1)
~ add_item("re2_handgun_ammo", 1)
# speaker: leon
从长椅下取出急救喷雾与手枪弹药，窗外的吊尸在雨里缓缓摇晃。
-> DONE

=== rpd_d_act_rec_to_ops ===
~ set_flag("world.rpd_d_reveal_operations", true)
# speaker: leon
双开红门后就是指挥室，平面图上的位置已经标出。
# returnToMap: rpd_d_operations
-> DONE

=== rpd_d_act_rec_to_hall ===
# speaker: leon
退回西侧卷帘门，中央大厅近在咫尺。
# returnToMap: rpd_d_main_hall
-> DONE

// --- 指挥室 ---

=== rpd_d_act_board ===
{ has_flag("event.rpd_d_board_seen"):
    # speaker: leon
    黑板上只剩几道粉笔划痕，地图已经取下。
    -> DONE
}
~ set_flag("event.rpd_d_board_seen", true)
~ add_item("re2_map_1f", 1)
~ complete_objective("rpd_demo_escape", "rpd_d_obj_map")
~ start_objective("rpd_demo_escape", "rpd_d_obj_office")
# flash: amber
# speaker: leon
从黑板上取下警局一楼地图——接待区、指挥室、办公室与暗房的位置终于连成一线。内门被铁链锁着，暂时打不开。
-> DONE

=== rpd_d_act_safe_memo ===
{ has_flag("event.rpd_d_safe_open"):
    # speaker: leon
    便笺上的刻度已经用过了——9、15、7，腰包到手，这张纸可以收起来了。
    -> DONE
}
{ has_flag("event.rpd_d_safe_memo_seen"):
    # speaker: leon
    再核对一遍那行铅笔字：左转至 9，右转至 15，再左转至 7。顺序不能颠倒。
    -> DONE
}
~ set_flag("event.rpd_d_safe_memo_seen", true)
# speaker: leon
调拨便笺背面用铅笔抄着一行给值班警官的备忘：「西侧办公室保险柜密码已重置——左转至 9，右转至 15，再左转至 7。」
-> DONE

=== rpd_d_act_ops_to_office ===
~ set_flag("world.rpd_d_reveal_west_office", true)
# speaker: leon
侧门通向里昂的办公室，绿色台灯从门缝里漏出来。
# returnToMap: rpd_d_west_office
-> DONE

=== rpd_d_act_ops_to_rec ===
# speaker: leon
推门回到红门外的接待区。
# returnToMap: rpd_d_reception
-> DONE

// --- 西侧办公室 ---

=== rpd_d_act_welcome_letter ===
{ has_flag("event.rpd_d_desk_open"):
    # speaker: leon
    欢迎信的使命完成了——N-E-D，抽屉已经打开。
    -> DONE
}
{ has_flag("event.rpd_d_welcome_seen"):
    # speaker: leon
    欢迎信上圈出的三个名字：Neil、Elliot、David。首字母连起来，就是桌锁的答案。
    -> DONE
}
~ set_flag("event.rpd_d_welcome_seen", true)
# speaker: leon
桌上压着马文写给新人的欢迎信：「里昂，你的欢迎桌左抽屉密码由你三位相邻老同事的名字首字母组成——Neil、Elliot、David。」
-> DONE

=== rpd_d_act_leon_desk ===
{ has_flag("event.rpd_d_desk_open"):
    # speaker: leon
    我的新人欢迎桌已经打开，扩容弹匣就在里面。
    -> DONE
}
# puzzle: code ;; NED ;; A,B,C,D,E,G,M,N,R ;; 新人欢迎桌字符锁 ;; 线索在桌面欢迎信：三位同事名字的首字母 ;; rpd_d_act_leon_desk_ok ;; rpd_d_act_leon_desk_fail
[PUZZLE]
-> DONE

=== rpd_d_act_leon_desk_ok ===
~ set_flag("event.rpd_d_desk_open", true)
~ add_item("re2_speed_loader", 1)
# flash: amber
# speaker: leon
拨正 N-E-D！抽屉弹开，里面躺着一只马蒂尔达手枪的高容量扩容弹匣。
{ has_flag("event.rpd_d_desk_open") and has_flag("event.rpd_d_safe_open"):
    ~ complete_objective("rpd_demo_escape", "rpd_d_obj_office")
    ~ start_objective("rpd_demo_escape", "rpd_d_obj_darkroom")
}
-> DONE

=== rpd_d_act_leon_desk_fail ===
# speaker: leon
三字母铜锁纹丝不动——桌面上的新人欢迎信提到了老同事的名字。
-> DONE

=== rpd_d_act_safe ===
{ has_flag("event.rpd_d_safe_open"):
    # speaker: leon
    保险柜已经打开，里面空了。
    -> DONE
}
# puzzle: safe ;; 9/15/7 ;; 1-15 ;; 办公室转盘保险柜 ;; 线索在指挥室便笺：按左-右-左顺序拨到对应刻度 ;; rpd_d_act_safe_ok ;; rpd_d_act_safe_fail
[PUZZLE]
-> DONE

=== rpd_d_act_safe_ok ===
~ set_flag("event.rpd_d_safe_open", true)
~ add_item("re2_hip_pouch", 1)
# flash: amber
# speaker: leon
转盘依次落锁——柜门弹开，里面是一只可扩展携带空间的皮革腰包。
{ has_flag("event.rpd_d_desk_open") and has_flag("event.rpd_d_safe_open"):
    ~ complete_objective("rpd_demo_escape", "rpd_d_obj_office")
    ~ start_objective("rpd_demo_escape", "rpd_d_obj_darkroom")
}
-> DONE

=== rpd_d_act_safe_fail ===
# speaker: leon
转盘卡住了——指挥室桌面的备忘便笺记录了这只保险柜的刻度。
-> DONE

=== rpd_d_act_office_to_ops ===
# speaker: leon
退回侧门就是指挥室。
# returnToMap: rpd_d_operations
-> DONE

=== rpd_d_act_office_to_dark ===
~ set_flag("world.rpd_d_reveal_dark_room", true)
# speaker: leon
走廊尽头亮起暗红的 Safe Light——那就是暗房。
# returnToMap: rpd_d_dark_room
-> DONE

// --- 暗房 ---

=== rpd_d_act_typewriter ===
{ has_flag("event.rpd_d_darkroom_done"):
    # speaker: leon
    打字机上已经放着打好的纸，这一章的探索到此存档。
    -> DONE
}
{ not (has_flag("event.rpd_d_board_seen") and has_flag("event.rpd_d_desk_open") and has_flag("event.rpd_d_safe_open")):
    # speaker: leon
    西侧的探索还没做完——先去指挥室取下一楼地图，并解开西侧办公室的办公桌与保险柜，再来此处存档结束本章。
    -> DONE
}
~ set_flag("event.rpd_d_darkroom_done", true)
~ add_flag("phase.rpd_d_chapter", 1)
~ complete_objective("rpd_demo_escape", "rpd_d_obj_darkroom")
~ complete_quest("rpd_demo_escape")
# flash: white
# titleCard: 第一章 完成 ;; 浣熊市警局 ;; RPD 初期 30 分钟 · 全流程还原
# speaker: leon
红灯下，打字机敲下最后一枚字符。从大厅监控到暗房存档，这条开局路线终于走到了尽头——但地下设施的三枚徽章，还在等着我们。
-> DONE

=== rpd_d_act_dark_to_office ===
# speaker: leon
推门离开红灯暗房，回到绿台灯下的办公室。
# returnToMap: rpd_d_west_office
-> DONE
