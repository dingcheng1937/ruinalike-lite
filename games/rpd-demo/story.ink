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
# speaker: marvin
新人，快到右前方服务台这边来！西侧卷帘门被警戒带锁死了，你先拿我桌上的小刀去割开它。
-> DONE

// --- 1F 中央大厅 ---

=== rpd_d_act_marvin ===
{ has_flag("event.rpd_d_marvin_knife"):
    # speaker: marvin
    去左侧半掩的卷帘铁闸把封锁胶带割开，走廊尽头能绕进西侧办公室。
    -> DONE
}
~ set_flag("event.rpd_d_marvin_knife", true)
~ add_item("re2_combat_knife", 1)
# speaker: marvin
情况比预想的糟糕……拿着这把战斗小刀防身，顺手去左侧把半掩卷帘铁闸上的黄色警戒带划开。
-> DONE

=== rpd_d_act_west_shutter ===
{ has_flag("unlock.rpd_d_shutter"):
    ~ set_flag("world.rpd_d_reveal_reception", true)
    # speaker: leon
    西侧卷帘铁闸已经敞开，退回平面图即可直接踏入西侧接待走廊。
    # returnToMap: rpd_d_reception
    -> DONE
}
{ has_item("re2_combat_knife", 1):
    ~ set_flag("unlock.rpd_d_shutter", true)
    ~ set_flag("world.rpd_d_reveal_reception", true)
    ~ complete_objective("rpd_demo_escape", "rpd_d_obj_shutter")
    ~ start_objective("rpd_demo_escape", "rpd_d_obj_office")
    # flash: amber
    # speaker: leon
    用战斗小刀划开黄色胶带、顶升铁闸——西侧接待走廊的通路已经出现在平面图上了。
    # returnToMap: rpd_d_reception
    -> DONE
}
# speaker: leon
沉重的卷帘闸门外缠着厚封锁胶带，空手拉不开。先去右前方绿色台灯下的服务台找那位受伤警官。
-> DONE

=== rpd_d_act_spade_hall ===
{ has_flag("unlock.rpd_d_spade"):
    ~ set_flag("world.rpd_d_reveal_west_office", true)
    # speaker: leon
    黑桃木门早已解锁，在平面图上可直接穿过捷径前往西侧办公室。
    # returnToMap: rpd_d_west_office
    -> DONE
}
{ has_item("re2_spade_key", 1):
    ~ set_flag("unlock.rpd_d_spade", true)
    ~ set_flag("world.rpd_d_reveal_west_office", true)
    ~ add_flag("phase.rpd_d_shortcuts", 1)
    # flash: amber
    # speaker: leon
    黑桃钥匙转动落锁！通往西侧办公室的近道已经全部贯通。
    # returnToMap: rpd_d_west_office
    -> DONE
}
# speaker: leon
二楼回廊角这扇桃花心木门镶着黄铜黑桃锁孔，目前打不开，只能从下方西侧铁闸绕路。
-> DONE

=== rpd_d_act_goddess ===
{ has_flag("event.rpd_d_secret_opened"):
    # speaker: leon
    女神雕像已移至一侧，通往警局地下的暖光石阶畅通无阻。
    -> DONE
}
{ has_item("re2_lion_medallion", 1):
    ~ remove_item("re2_lion_medallion", 1)
    ~ set_flag("event.rpd_d_lion_taken", true)
    ~ set_flag("event.rpd_d_secret_opened", true)
    ~ complete_objective("rpd_demo_escape", "rpd_d_obj_finale")
    ~ complete_quest("rpd_demo_escape")
    # flash: white
    # titleCard: 地下密道已开启 ;; 浣熊市警局 · 西翼闭环通关 ;; 看图索骥与双捷径验证完成
    # speaker: leon
    沉重的狮子徽章严丝合缝卡进凹槽！石座机关轰然滑退，通往地下设施的秘密阶梯在暖光中显现出来。
    -> DONE
}
# speaker: leon
女神像大理石底座中央留着一枚刻有狮纹轮廓的圆形凹槽，还缺一枚狮子徽章。
-> DONE

// --- 西侧接待走廊 ---

=== rpd_d_act_rec_aid ===
{ has_flag("event.rpd_d_rec_aid"):
    # speaker: leon
    夹板便笺上潦草记着一行提示：「西侧办公桌的欢迎字符密码是老同事名首字母——NED」。
    -> DONE
}
~ set_flag("event.rpd_d_rec_aid", true)
~ add_item("re2_first_aid", 1)
# speaker: leon
从壁挂柜取出一瓶急救喷雾。窗台压着的便笺写着：「迎新桌密码就在三个字母里——NED」。
-> DONE

=== rpd_d_act_rec_to_office ===
~ set_flag("world.rpd_d_reveal_west_office", true)
# speaker: leon
正前方虚掩的橡木门后亮着绿色台灯，我已经在平面图上标出了西侧办公室的路线。
# returnToMap: rpd_d_west_office
-> DONE

=== rpd_d_act_rec_to_ops ===
{ has_flag("unlock.rpd_d_ops_chain"):
    ~ set_flag("world.rpd_d_reveal_operations", true)
    # speaker: leon
    作战室门口的铁链已经截断，可以退回平面图直接进入。
    # returnToMap: rpd_d_operations
    -> DONE
}
{ has_item("re2_bolt_cutters", 1):
    ~ set_flag("unlock.rpd_d_ops_chain", true)
    ~ set_flag("world.rpd_d_reveal_operations", true)
    # flash: amber
    # speaker: leon
    重型断线钳咔嚓一声剪断锈铁链！作战室的门道已经在平面图上敞开。
    # returnToMap: rpd_d_operations
    -> DONE
}
# speaker: leon
左侧厚铁门被手腕粗的锈铁链死死锁住，光靠小刀撬不开，先去前方的西侧办公室找工具。
-> DONE

=== rpd_d_act_rec_to_hall ===
# speaker: leon
从半掩铁闸回望中央大厅的方向。
# returnToMap: rpd_d_main_hall
-> DONE

// --- 西侧办公室 ---

=== rpd_d_act_leon_desk ===
{ has_flag("event.rpd_d_desk_open"):
    # speaker: leon
    我的新人欢迎桌已经打开，里面曾存放着黑桃钥匙与 9V 电池。
    -> DONE
}
# puzzle: code ;; NED ;; A,B,C,D,E,G,M,N,R ;; 新人欢迎桌字符锁 ;; 接待处便笺提示的 3 位字母：NED ;; rpd_d_act_leon_desk_ok ;; rpd_d_act_leon_desk_fail
[PUZZLE]
-> DONE

=== rpd_d_act_leon_desk_ok ===
~ set_flag("event.rpd_d_desk_open", true)
~ add_item("re2_spade_key", 1)
~ add_item("re2_battery", 1)
# flash: amber
# speaker: leon
拨正 N-E-D！抽屉弹开，里面是一枚黄铜黑桃钥匙和一节完好的 9V 电池。
{ has_flag("event.rpd_d_desk_open") and has_flag("event.rpd_d_cutters_taken"):
    ~ complete_objective("rpd_demo_escape", "rpd_d_obj_office")
    ~ start_objective("rpd_demo_escape", "rpd_d_obj_ops")
}
-> DONE

=== rpd_d_act_leon_desk_fail ===
# speaker: leon
三字母铜锁纹丝不动——滚轮上翻历史记录能找回接待走廊便笺写的欢迎词。
-> DONE

=== rpd_d_act_bolt_cutters ===
{ has_flag("event.rpd_d_cutters_taken"):
    # speaker: leon
    修理台上只剩几只空纸箱。
    -> DONE
}
~ set_flag("event.rpd_d_cutters_taken", true)
~ add_item("re2_bolt_cutters", 1)
# speaker: leon
拿下右边修理台上的红柄重型断线钳，现在可以回接待走廊剪断作战室门链了。
{ has_flag("event.rpd_d_desk_open") and has_flag("event.rpd_d_cutters_taken"):
    ~ complete_objective("rpd_demo_escape", "rpd_d_obj_office")
    ~ start_objective("rpd_demo_escape", "rpd_d_obj_ops")
}
-> DONE

=== rpd_d_act_spade_office ===
{ has_flag("unlock.rpd_d_spade"):
    # speaker: leon
    黑桃木门正对着中央大厅回廊，退回地图可一步穿越捷径。
    # returnToMap: rpd_d_main_hall
    -> DONE
}
{ has_item("re2_spade_key", 1):
    ~ set_flag("unlock.rpd_d_spade", true)
    ~ add_flag("phase.rpd_d_shortcuts", 1)
    # flash: amber
    # speaker: leon
    黑桃钥匙咔哒解锁！捷径 #1 已打通：从这扇门可直接连回 1F 中央大厅。
    # returnToMap: rpd_d_main_hall
    -> DONE
}
# speaker: leon
这扇暗木门上的黄铜护板刻着黑桃标志，需要先解开身边带黑桃钥匙的新人欢迎桌。
-> DONE

=== rpd_d_act_office_to_rec ===
# speaker: leon
朝左下角敞开的走廊门看去，返回西侧接待走廊。
# returnToMap: rpd_d_reception
-> DONE

// --- 作战室 ---

=== rpd_d_act_ops_board ===
~ set_flag("event.rpd_d_board_seen", true)
# speaker: leon
绿黑板角落保留着三枚清晰粉笔图案，从左到右依次是【狮子 → 枝叶 → 飞鸟】。
-> DONE

=== rpd_d_act_ops_gadget ===
{ has_flag("event.rpd_d_gadget_taken"):
    # speaker: leon
    军用补给箱已经清空。
    -> DONE
}
~ set_flag("event.rpd_d_gadget_taken", true)
~ add_item("re2_electronic_gadget", 1)
# speaker: leon
从军用箱取出 C4 电子电路盒。随身物品栏已亮起「可组合」，点击右下「电池」或「电子装置」即可合成为 C4 引爆器！
-> DONE

=== rpd_d_combine_detonator ===
{ has_flag("event.rpd_d_detonator_crafted"):
    # speaker: leon
    引爆器已经完成组装。
    -> DONE
}
{ has_item("re2_battery", 1) and has_item("re2_electronic_gadget", 1):
    ~ remove_item("re2_battery", 1)
    ~ remove_item("re2_electronic_gadget", 1)
    ~ add_item("re2_detonator", 1)
    ~ set_flag("event.rpd_d_detonator_crafted", true)
    # flash: amber
    # speaker: leon
    将 9V 电池咔哒扣进电子装置卡槽，红色引爆指示灯稳稳亮起！现在去点击左侧裂纹墙上的 C4 炸药。
    -> DONE
}
# speaker: leon
电池与电子装置尚未凑齐。
-> DONE

=== rpd_d_act_ops_c4 ===
{ has_flag("world.rpd_d_c4_blasted"):
    ~ set_flag("world.rpd_d_reveal_vault", true)
    # speaker: leon
    砖墙破口之后金光隐约，退回地图即可进入雕像保管室。
    # returnToMap: rpd_d_vault
    -> DONE
}
{ has_item("re2_detonator", 1):
    ~ remove_item("re2_detonator", 1)
    ~ set_flag("world.rpd_d_c4_blasted", true)
    ~ set_flag("world.rpd_d_reveal_vault", true)
    ~ complete_objective("rpd_demo_escape", "rpd_d_obj_ops")
    ~ start_objective("rpd_demo_escape", "rpd_d_obj_medallion")
    # flash: white
    # speaker: leon
    轰——！剧烈爆破声震落整片石灰，左侧砖墙炸开缺口，雕像保管室的入口已经显现在平面图上！
    # returnToMap: rpd_d_vault
    -> DONE
}
# speaker: leon
裂纹砖墙中央绑着块 C4 炸药，还差电引爆器——查看军用箱并点击右下角「随身物品」把电池和电子装置组合起来。
-> DONE

=== rpd_d_act_ops_to_rec ===
# speaker: leon
推开作战室右侧铁门，准备在地图上返回接待走廊。
# returnToMap: rpd_d_reception
-> DONE

// --- 雕像保管室 ---

=== rpd_d_act_lion_statue ===
{ has_flag("event.rpd_d_lion_taken"):
    # speaker: leon
    石质狮子底座已经空出。
    -> DONE
}
# puzzle: symbols ;; 狮子/枝叶/飞鸟 ;; 狮子,独角兽,少女,枝叶,飞鸟,毒蛇,弓箭 ;; 狮子石像浮雕转盘 ;; 依作战室黑板粉笔顺序排列三枚符号 ;; rpd_d_act_lion_statue_ok ;; rpd_d_act_lion_statue_fail
[PUZZLE]
-> DONE

=== rpd_d_act_lion_statue_ok ===
~ set_flag("event.rpd_d_lion_taken", true)
~ add_item("re2_lion_medallion", 1)
~ complete_objective("rpd_demo_escape", "rpd_d_obj_medallion")
~ start_objective("rpd_demo_escape", "rpd_d_obj_finale")
# flash: amber
# speaker: leon
按「狮子 — 枝叶 — 飞鸟」压入机关，沉甸甸的狮子徽章从底座弹了出来！顺手看看右墙这扇防盗侧门能不能抄近道。
-> DONE

=== rpd_d_act_lion_statue_fail ===
# speaker: leon
石像底座转盘纹丝不动——往上翻看历史记录确认作战室黑板上的三枚图案。
-> DONE

=== rpd_d_act_vault_shortcut ===
{ has_flag("unlock.rpd_d_vault_latch"):
    # speaker: leon
    保管室侧门早已打开，从这里一步即可直返西侧办公室，再经黑桃门直回大厅。
    # returnToMap: rpd_d_west_office
    -> DONE
}
~ set_flag("unlock.rpd_d_vault_latch", true)
~ add_flag("phase.rpd_d_shortcuts", 1)
# flash: amber
# speaker: leon
咔啷拔开防盗侧门滑栓——捷径 #2 打通！经西侧办公室与黑桃门，两步就能直回中央大厅女神像前。
# returnToMap: rpd_d_west_office
-> DONE

=== rpd_d_act_vault_to_ops ===
# speaker: leon
朝碎砖爆破缺口回望作战室。
# returnToMap: rpd_d_operations
-> DONE
