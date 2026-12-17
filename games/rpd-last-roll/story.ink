EXTERNAL has_flag(path)
EXTERNAL set_flag(path, value)
EXTERNAL add_flag(path, delta)
EXTERNAL has_item(id, count)
EXTERNAL add_item(id, count)
EXTERNAL remove_item(id, count)
EXTERNAL start_quest(quest_id)
EXTERNAL start_objective(quest_id, objective_id)
EXTERNAL complete_objective(quest_id, objective_id)
EXTERNAL complete_quest(quest_id)
EXTERNAL has_file(id)
EXTERNAL unlock_file(id)
EXTERNAL get_hp()
EXTERNAL damage_hp(amount)
EXTERNAL heal_hp(amount)
EXTERNAL combat_is_cleared(encounter_id)
EXTERNAL combat_get_ammo(weapon_id)
EXTERNAL combat_add_ammo(weapon_id, amount)
EXTERNAL combat_repair_knife(amount)

=== lr_init ===
~ start_quest("lr_mission")
# titleCard: R.P.D.：最后一卷胶卷 ;; 西翼 1F 短局行动 ;; 搜刮整备 · 纵深搏杀 · 权衡撤离
# speaker: claire
记录上说，昨夜十一点十分封锁北廊后，再没人进出。可我看见有人被拖过那扇窗。我要把原件从西侧办公室带回来。
# speaker: claire
按 M 打开地图，点西侧接待处。经南廊去作战室，找北墙高窗。按 H 可标出调查点，按 B 整理装备。
-> DONE

=== lr_use_first_aid ===
{ get_hp() >= 100:
    # speaker: claire
    体力状态完好，急救喷雾留着应对接下来的重度威胁。
    -> DONE
}
~ remove_item("first_aid_spray", 1)
~ heal_hp(60)
# flash: amber
# speaker: claire
喷洒警用急救喷雾覆盖伤口（恢复 +60 HP）。
-> DONE

=== lr_use_green_herb ===
{ get_hp() >= 100:
    # speaker: claire
    体力已满，绿色草药先留着调配。
    -> DONE
}
~ remove_item("green_herb", 1)
~ heal_hp(30)
# flash: amber
# speaker: claire
敷上绿色草药缓解疼痛（恢复 +30 HP）。
-> DONE

=== lr_use_mixed_herb ===
{ get_hp() >= 100:
    # speaker: claire
    体力已是最佳状态，暂不用药。
    -> DONE
}
~ remove_item("mixed_herb", 1)
~ heal_hp(100)
# flash: amber
# speaker: claire
服下红绿混合草药，体力完全恢复（+100 HP）。
-> DONE

=== lr_combine_mixed_herb ===
{ has_item("green_herb", 1) and has_item("red_herb", 1):
    ~ remove_item("green_herb", 1)
    ~ remove_item("red_herb", 1)
    ~ add_item("mixed_herb", 1)
    # flash: amber
    # speaker: claire
    将绿草药与红草药揉合装瓶，制成了【红绿混合草药】！
    -> DONE
}
# speaker: claire
调配红绿混合草药需要同时持有绿色草药与红色草药。
-> DONE

=== lr_act_typewriter ===
# speaker: claire
老式机械打字机仍可正常使用，可以把当前位置、手提箱排版与剩余弹药记录下来。
+ [在打字机上保存进度]
    # openSave
    -> DONE
+ [暂不存档]
    -> DONE

=== lr_act_hall_spade ===
{ has_flag("unlock.spade_shortcut"):
    # speaker: claire
    黑桃门应急闩已经拉开，从西侧办公室可直接穿回中央大厅。
    -> DONE
}
# speaker: claire
大厅这一侧没有锁孔，门闩在西侧办公室里面——一旦进去拉开它，撤退路线就能大幅缩短。
-> DONE

=== lr_act_hall_extract ===
{ has_flag("event.run_completed"):
    # speaker: claire
    本次西翼行动情报已交接完毕（档位：{ has_flag("event.photo_developed") ? "完整铁证" : "保底封锁记录" }）。
    -> DONE
}
{ not has_flag("event.record_taken"):
    # speaker: claire
    手里还没有《封锁记录》，空手交接等于白跑一趟——经西侧接待处与作战室去西侧办公室取回它吧。
    -> DONE
}
{ has_item("developed_photo", 1):
    # speaker: claire
    《封锁记录》和暗房冲洗出的《显影现场照片》都在手里！现在在前台交接吗？
    * [提交《封锁记录》+《显影现场照片》（完整铁证撤离）]
        ~ set_flag("event.extract_tier", "photo")
        ~ set_flag("event.run_completed", true)
        ~ complete_objective("lr_mission", "obj_extract")
        ~ complete_quest("lr_mission")
        # flash: white
        # ending: 完整铁证 · 完美撤离 ;; 记录写着「23:10 封锁北廊，无人进出」。一小时后，两个人拖着一名警员穿过北廊。照片里的挂钟指向 00:10。你把它们一起装进了证物袋。
        # speaker: claire
        两条证据相互印证，彻底揭开了 00:10 北廊拖人的真相——本次出击完美达成！
        -> DONE
    + [稍后再交接]
        -> DONE
}
# speaker: claire
已经拿到《封锁记录》！可以选择此刻稳妥保底撤离，或者继续深入保管室 106 柜与暗房冲洗铁证照片。
* [立即在前台提交《封锁记录》（保底撤离）]
    ~ set_flag("event.extract_tier", "record")
    ~ set_flag("event.run_completed", true)
    ~ complete_objective("lr_mission", "obj_extract")
    ~ complete_quest("lr_mission")
    # flash: amber
    # ending: 封锁记录 · 安全撤离 ;; 值班记录已经移交。106 号柜的胶卷留在了西翼，北廊那一分钟，仍然只有纸上的说法。
    # speaker: claire
    安全第一！先把这份《封锁记录》稳稳带回大厅交差，虽然没拿到 106 胶卷，但也保住了全身而退。
    -> DONE
+ [再去保管室与暗房碰碰运气]
    -> DONE

=== lr_act_rec_spray ===
{ has_flag("event.spray_taken"):
    # speaker: claire
    急救箱已经空了。
    -> DONE
}
~ set_flag("event.spray_taken", true)
~ add_item("first_aid_spray", 1)
# flash: amber
# speaker: claire
从西侧接待处桌下找出一瓶【急救喷雾】，已自动同步入战术手提箱待整理区！
-> DONE

=== lr_act_south_door ===
# speaker: claire
通往北翼的木门从里面被重物顶死，必须从旁边的 1F 作战室北墙高窗翻过去。
-> DONE

=== lr_act_ops_window ===
{ has_flag("unlock.window_open"):
    # speaker: claire
    作战室北墙高窗已经拨开，可以随时翻向翻窗平台。
    -> DONE
}
~ set_flag("unlock.window_open", true)
# flash: amber
# speaker: claire
踩稳木箱拨开北墙高窗插销——窗外正是通往西翼北廊的翻窗平台！
-> DONE

=== lr_enter_entry ===
{ has_flag("event.entry_cleared"):
    -> DONE
}
# speaker: claire
# mood: alert
刚翻出高窗落地，黑暗走廊里就窜出两道腐烂身影扑向平台！
# combat: preset:enc_entry_guard
[COMBAT]
-> DONE

=== lr_act_entry_combat ===
{ has_flag("event.entry_cleared"):
    # speaker: claire
    平台威胁已经解除，前后两条分岔路线均已畅通。
    -> DONE
}
# speaker: claire
# mood: alert
整理呼吸，再度迎击翻窗平台的感染者！
# combat: preset:enc_entry_guard
[COMBAT]
-> DONE

=== lr_entry_combat_win ===
~ set_flag("event.entry_cleared", true)
~ combat_add_ammo("pistol", 3)
# speaker: claire
成功肃清翻窗平台上的感染者（额外回收 9mm 弹药 +3）！碎窗边有快装器和两发霰弹，穿过要损失 15 体力。另一边是后勤药箱。
-> DONE

=== lr_entry_combat_flee ===
{ combat_get_ammo("pistol") == 0 && combat_get_ammo("shotgun") == 0:
    ~ combat_add_ammo("pistol", 4)
    # speaker: claire
    从退路搜出应急手枪弹 4 发。重新交战时先按 R 装填。
}
# speaker: claire
# mood: alert
退到高窗边，作战室方向已标出（敌方伤势已保留）。整理好手提箱或补给后可再次突围！
# returnToMap: ops
-> DONE

=== lr_enter_short_glass ===
{ not has_flag("event.glass_crossed"):
    ~ set_flag("event.glass_crossed", true)
    ~ damage_hp(15)
    ~ combat_add_ammo("shotgun", 2)
    ~ add_item("speed_loader", 1)
    # shake: light
    # flash: red
    # speaker: claire
    # mood: injured
    玻璃划破了小腿（-15 HP）。从弹带上取下快速装弹器和两发霰弹。按 B 旋转配件，让星标落在手枪上。
    -> DONE
}
# speaker: claire
贴着墙根小心避开最密集的碎玻璃，安全穿过近路。
-> DONE

=== lr_act_short_glass_check ===
# speaker: claire
碎玻璃和翻倒的金属架几乎封住半条走廊，这是为了抢时间付出的体力代价。
-> DONE

=== lr_act_service_sign ===
# speaker: claire
墙面旧指示牌标注：东侧尽头是未上锁的“后勤补给间”，北侧直通西侧办公室外廊。
-> DONE

=== lr_act_cache_box ===
{ has_flag("event.cache_looted"):
    # speaker: claire
    红色补给箱里的物资已全部搜刮一空。
    -> DONE
}
~ set_flag("event.cache_looted", true)
~ combat_add_ammo("pistol", 5)
~ combat_repair_knife(35)
~ add_item("laser_sight", 1)
~ add_item("hip_pouch", 1)
~ add_item("green_herb", 1)
~ add_item("red_herb", 1)
# flash: amber
# speaker: claire
找到 5 发手枪弹、激光瞄具、腰包和红绿草药，修复小刀 35%。按 B 调配草药，或旋转瞄具让星标接触手枪。
-> DONE

=== lr_act_gate_scout ===
{ has_flag("event.record_taken"):
    # speaker: claire
    已有《封锁记录》在手：正门进保管室有重甲狂徒守卫（硬打可保体力或拼精防）；左侧维修通道避战但必扣 -20 HP。若弹药与体力都见底，不如从办公室黑桃门立刻撤回大厅！
    -> DONE
}
# speaker: claire
办公室门口游荡着守卫，先清理门前威胁再进西侧办公室取《封锁记录》。
-> DONE

=== lr_act_office_combat ===
{ has_flag("event.office_cleared"):
    # speaker: claire
    办公室门口的守卫已全部清理，木门畅通。
    -> DONE
}
# speaker: claire
# mood: alert
握紧武器迎击卡在西侧办公室门前的感染者与投掷手！
# combat: preset:enc_office_guard
[COMBAT]
-> DONE

=== lr_office_combat_win ===
~ set_flag("event.office_cleared", true)
~ combat_add_ammo("pistol", 3)
# speaker: claire
肃清西侧办公室门前守卫（回收 9mm 弹药 +3）！木门已无阻拦，现在可以进入西侧办公室取《封锁记录》。
# returnToMap: office
-> DONE

=== lr_office_combat_flee ===
{ combat_get_ammo("pistol") == 0 && combat_get_ammo("shotgun") == 0:
    ~ combat_add_ammo("pistol", 4)
    # speaker: claire
    从退路搜出应急手枪弹 4 发。重新交战时先按 R 装填。
}
# speaker: claire
# mood: alert
退回办公室外廊安全掩体后方，敌人的伤势与击杀进度均已保留！可先去补给间调整状态再来收尾。
# returnToMap: gate
-> DONE

=== lr_act_office_record ===
{ has_flag("event.record_taken"):
    # speaker: claire
    《封锁记录》已经收好。
    -> DONE
}
~ set_flag("event.record_taken", true)
~ add_item("lockdown_record", 1)
~ add_item("shotgun_choke", 1)
~ unlock_file("file_lockdown_record")
# flash: amber
# speaker: claire
《封锁记录》下压着一枚霰弹收束器。拉开东墙黑桃门就能回大厅交接。要查清 00:10 的事，得带着记录去 106 号柜找胶卷，再到暗房显影。
-> DONE

=== lr_act_office_spade ===
{ has_flag("unlock.spade_shortcut"):
    # speaker: claire
    黑桃门应急闩已拉开。
    -> DONE
}
~ set_flag("unlock.spade_shortcut", true)
~ complete_objective("lr_mission", "obj_reach_office")
~ start_objective("lr_mission", "obj_store_film")
~ start_objective("lr_mission", "obj_extract")
# flash: amber
# speaker: claire
咔哒拉开黑桃门应急闩！现在地图上已开通从西侧办公室直通 1F 中央大厅的单向撤离捷径。
-> DONE

=== lr_enter_maint_duct ===
{ not has_flag("event.maint_crossed"):
    ~ set_flag("event.maint_crossed", true)
    ~ set_flag("event.store_bypassed", true)
    ~ damage_hp(20)
    # shake: light
    # flash: red
    # speaker: claire
    # mood: injured
    顶着管道锈刺硬生生爬过维修通道（损失 -20 HP），成功绕开正门重甲守卫溜到保管室后方！
    -> DONE
}
~ set_flag("event.store_bypassed", true)
# speaker: claire
再次顺着熟悉的维修通道潜入保管室后侧，避开了正门视线。
-> DONE

=== lr_act_maint_pipe ===
# speaker: claire
窄管道尽头的铁栅已经掀开，另一侧就是保管室 106 号证物柜。
-> DONE

=== lr_act_store_combat ===
{ has_flag("event.store_cleared"):
    # speaker: claire
    保管室正门守卫已被彻底消灭，铁门大开。
    -> DONE
}
# speaker: claire
# mood: alert
正面压向保管室正门，迎战披甲狂徒与感染者！
# combat: preset:enc_store_guard
[COMBAT]
-> DONE

=== lr_store_combat_win ===
~ set_flag("event.store_cleared", true)
~ combat_add_ammo("shotgun", 4)
# speaker: claire
漂亮！正面击倒了保管室重甲狂徒（缴获霰弹 +4），正门已畅通，可以进去开启 106 号证物柜！
# returnToMap: store
-> DONE

=== lr_store_combat_flee ===
{ combat_get_ammo("pistol") == 0 && combat_get_ammo("shotgun") == 0:
    ~ combat_add_ammo("pistol", 4)
    # speaker: claire
    从退路搜出应急手枪弹 4 发。重新交战时先按 R 装填。
}
# speaker: claire
# mood: alert
顶着重甲压力成功退回外廊掩体（狂徒剩余血量已保留）。若弹药不足但体力尚可，可以从地图上选择左侧「维修道 -20 HP」绕开守卫潜入保管室！
# returnToMap: gate
-> DONE

=== lr_act_store_106 ===
{ has_flag("event.film_taken"):
    # speaker: claire
    106 号柜内的胶卷已经取走。
    -> DONE
}
~ set_flag("event.film_taken", true)
~ add_item("roll_film", 1)
# flash: amber
# speaker: claire
输入 106 弹开铁皮柜，取出【未冲洗的现场胶卷】！前往相邻的 1F 暗房安全屋把它冲洗显影，再经西侧办公室黑桃门捷径撤回大厅！
-> DONE

=== lr_act_dark_sink ===
{ has_flag("event.photo_developed"):
    # speaker: claire
    胶卷已经冲洗显影完成。
    -> DONE
}
{ has_item("roll_film", 1):
    ~ remove_item("roll_film", 1)
    ~ set_flag("event.photo_developed", true)
    ~ add_item("developed_photo", 1)
    ~ unlock_file("file_developed_photo")
    ~ complete_objective("lr_mission", "obj_store_film")
    # flash: amber
    # speaker: claire
    相纸在暗红药水里逐渐显影——00:10 北廊拖走警员的画面清晰可见！获得【显影现场照片】（已收录档案 F），快回大厅前台交接！
    -> DONE
}
# speaker: claire
显影槽已经备好，去证物保管室 106 号柜取回胶卷即可冲洗。
-> DONE

=== lr_combat_defeat ===
~ set_flag("event.run_failed", true)
~ set_flag("event.extract_tier", "lost")
~ heal_hp(25)
# shake: heavy
# flash: red
# ending: 出击失败 ;; 救援队把你拖出了封锁区。读取交战前的存档，试试先稳瞄头部，或转身撤退，保留已造成的伤势。
# speaker: claire
# mood: injured
防线崩溃重伤倒地，随身出击任务宣告失败（体力剩余 25 HP）。请重开出击或读档再战！
# returnToMap: hall
-> DONE
