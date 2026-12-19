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
~ temp layout = RANDOM(1, 96)
~ temp route = layout % 6
~ set_flag("maze.version", 2)
{ route < 2:
    ~ set_flag("maze.first_service", true)
}
~ set_flag("maze.entry", layout)
~ set_flag("maze.office", 1 + (layout / 4))
~ set_flag("maze.store", RANDOM(1, 96))
{ route == 2 || route == 3:
    ~ set_flag("maze.first_cache", true)
}
{ route == 4 || route == 5:
    ~ set_flag("maze.first_power", true)
}
{ route == 1 || route == 3:
    ~ set_flag("maze.last_power", true)
}
{ route == 0 || route == 5:
    ~ set_flag("maze.loop", true)
}
{ route == 0 || route == 2:
    ~ set_flag("maze.detour", true)
}
{ route != 1 && route != 4:
    ~ set_flag("maze.side", true)
}
{ route != 3 && route != 5:
    ~ set_flag("maze.east", true)
}
{ RANDOM(0, 3) == 0:
    ~ set_flag("maze.guarded", true)
}
{ RANDOM(0, 1) == 1:
    ~ set_flag("maze.trap", true)
}
~ start_quest("lr_mission")
# titleCard: R.P.D.：最后一卷胶卷 ;; 西翼 1F 短局行动 ;; 搜刮整备 · 纵深搏杀 · 权衡撤离
# speaker: claire
记录上说，昨夜十一点十分封锁北廊后，再没人进出。可我看见有人被拖过那扇窗。我要把原件从西侧办公室带回来。
# speaker: claire
按 H 标出画面里的调查点和出口。从大厅左侧的西侧走廊门出发，经南廊去作战室找北墙高窗。按 B 整理装备。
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
    ~ set_flag("reveal.entry", true)
    # speaker: claire
    高窗敞开着，窗外就是翻窗平台。
    # returnToMap: entry
    -> DONE
}
~ set_flag("unlock.window_open", true)
~ set_flag("reveal.entry", true)
# flash: amber
# speaker: claire
踩稳木箱拨开北墙高窗插销——窗外的翻窗平台标在了平面图上。
# returnToMap: entry
-> DONE

=== lr_enter_entry ===
{ has_flag("event.entry_cleared"):
    -> DONE
}
# speaker: claire
# mood: alert
铁床后面能躲飞斧。两个人正朝我冲过来，得赶在他们拆掉铁床前解决投掷手。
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
~ set_flag("reveal.short_glass", true)
~ set_flag("reveal.service_corridor", true)
~ set_flag("reveal.supply_cache", true)
~ set_flag("reveal.switchroom", true)
~ combat_add_ammo("pistol", 1)
# speaker: claire
左侧碎窗能直达外廊，得挨一下玻璃划伤（15 体力）。右门的指示灯亮了，通往{has_flag("maze.first_cache"):后勤补给间|{has_flag("maze.first_power"):备用配电室|后勤通道}}。捡到一发手枪弹。查配电箱可看完整线路，也可以消耗保险丝开直达门。
-> DONE

=== lr_entry_combat_flee ===
{ combat_get_ammo("pistol") == 0 && combat_get_ammo("shotgun") == 0:
    ~ combat_add_ammo("pistol", 4)
    # speaker: claire
    从退路搜出应急手枪弹 4 发。重新交战前可以调整腰带。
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
{has_flag("maze.side"):配电室的门还开着。}{not has_flag("maze.detour"):东侧可以去补给间。}{not has_flag("maze.loop") && not has_flag("maze.last_power"):北梯直通外廊。}
-> DONE

=== lr_act_cache_box ===
{ has_flag("event.cache_looted"):
    # speaker: claire
    红色补给箱里的物资已全部搜刮一空。
    -> DONE
}
~ set_flag("event.cache_looted", true)
{ has_flag("maze.first_power"):
    ~ combat_add_ammo("pistol", 3)
    ~ combat_add_ammo("shotgun", 1)
- else:
    ~ combat_add_ammo("pistol", 5)
}
~ combat_repair_knife(35)
~ add_item("laser_sight", 1)
~ add_item("hip_pouch", 1)
~ add_item("green_herb", 1)
~ add_item("red_herb", 1)
# flash: amber
# speaker: claire
找到{has_flag("maze.first_power"): 3 发手枪弹和 1 发霰弹| 5 发手枪弹}、激光瞄具、腰包和红绿草药，修复小刀 35%。按 B 调配草药，或旋转瞄具让星标接触手枪。
-> DONE

=== lr_act_gate_scout ===
{ has_flag("event.record_taken"):
    # speaker: claire
    《封锁记录》已经到手。{has_flag("unlock.spade_shortcut"):回办公室走黑桃门就能撤离。|回办公室拉开黑桃门的应急闩就能撤离。}
    正门有重甲守卫。红光重击可以用掩体挡一次，没掩体时侧闪或打断持械手。
    {
    - has_flag("event.maint_crossed"):
        维修通道已经清理过，再走不用消耗体力。
    - get_hp() <= 20:
        只剩 {get_hp()} HP，爬管道需要至少 21 HP。先治疗，或者带着记录撤离。
    - else:
        爬维修管道能避战，扣除 20 HP 后还剩 {get_hp() - 20} HP。
    }
    { combat_get_ammo("pistol") + combat_get_ammo("shotgun") < 4:
        两把枪加起来不到四发。硬闯之前，先看看有没有漏掉的补给。
    }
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
~ set_flag("reveal.office", true)
~ combat_add_ammo("pistol", 1)
# speaker: claire
肃清西侧办公室门前守卫（回收 9mm 弹药 +1）！木门已无阻拦，现在可以进入西侧办公室取《封锁记录》。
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
{ has_flag("event.scarcity_trial"):
    ~ unlock_file("file_lockdown_record")
    # speaker: claire
    记录到手了。弹药盒是空的。手枪还剩 {combat_get_ammo("pistol")} 发，霰弹 {combat_get_ammo("shotgun")} 发，生命 {get_hp()}。
    打开东墙的黑桃门就能回大厅交记录。追胶卷得回岔口，穿过保管室去找 106 号柜。
    { get_hp() <= 20:
        维修通道会扣 20 点生命，至少要有 21 点才能进去。走正门就得对付重甲守卫。
    - else:
        正门有重甲守卫。绕维修通道能避战，穿过去还剩 {get_hp() - 20} 点生命。
    }
    -> DONE
}
~ add_item("shotgun_choke", 1)
~ combat_add_ammo("shotgun", 3)
~ unlock_file("file_lockdown_record")
# flash: amber
# speaker: claire
《封锁记录》下压着三发霰弹和一枚霰弹收束器。拉开东墙黑桃门就能回大厅交接。要查清 00:10 的事，得带着记录去 106 号柜找胶卷，再到暗房显影。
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
~ set_flag("reveal.store", true)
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
顶着重甲压力成功退回外廊掩体（狂徒剩余血量已保留）。若弹药不足但体力尚可，可以点外廊左侧的维修梯（-20 HP）绕开守卫潜入保管室！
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

// ---- 场景出口：先在画面里推开门、打通去向，再回到平面图选择下一站 ----

=== lr_exit_hall_west ===
{ not has_flag("reveal.reception"):
    ~ set_flag("reveal.reception", true)
    # speaker: claire
    推开大厅西侧的走廊门，冷风从缝里灌进来。西侧接待处标在了平面图上。
    # returnToMap: reception
    -> DONE
}
# speaker: claire
西侧走廊门开着，通往接待处。
# returnToMap: reception
-> DONE

=== lr_exit_rec_hall ===
# speaker: claire
大厅侧门就在身后。
# returnToMap: hall
-> DONE

=== lr_exit_rec_south ===
{ not has_flag("reveal.south"):
    ~ set_flag("reveal.south", true)
    # speaker: claire
    拉开锈住的铁栅，门后是往南延伸的西侧长廊。
    # returnToMap: south
    -> DONE
}
# speaker: claire
铁栅后面就是西侧长廊南段。
# returnToMap: south
-> DONE

=== lr_exit_south_ops ===
{ not has_flag("reveal.ops"):
    ~ set_flag("reveal.ops", true)
    # speaker: claire
    侧门没锁，门牌写着「作战室」。黑板上的红线也许能告诉我怎么绕过北廊。
    # returnToMap: ops
    -> DONE
}
# speaker: claire
作战室侧门半掩着。
# returnToMap: ops
-> DONE

=== lr_exit_south_rec ===
# speaker: claire
接待处的铁栅在长廊尽头。
# returnToMap: reception
-> DONE

=== lr_exit_ops_south ===
# speaker: claire
从侧门退回南廊。
# returnToMap: south
-> DONE

=== lr_exit_entry_glass ===
~ set_flag("reveal.short_glass", true)
{ not has_flag("event.glass_crossed") && get_hp() < 16:
    # speaker: claire
    # mood: injured
    窗洞边全是碎玻璃。以现在的体力硬钻过去会撑不住，至少要 16 HP。
    -> DONE
}
# speaker: claire
碎玻璃窗洞后面是一条近路，警员的弹带还挂在窗框上。
# returnToMap: short_glass
-> DONE

=== lr_exit_entry_service ===
{ not has_flag("reveal.service_corridor"):
    ~ set_flag("reveal.service_corridor", true)
    # speaker: claire
    推开后勤铁门，里面是一条安静的绕远通道。
    # returnToMap: service_corridor
    -> DONE
}
# speaker: claire
后勤通道的铁门开着。
# returnToMap: service_corridor
-> DONE

=== lr_exit_entry_ops ===
# speaker: claire
攀上窗台就能翻回作战室。
# returnToMap: ops
-> DONE

=== lr_exit_glass_gate ===
{ not has_flag("reveal.gate"):
    ~ set_flag("reveal.gate", true)
    # speaker: claire
    近路尽头的门通向办公室外廊，那里有人影在晃。
    # returnToMap: gate
    -> DONE
}
# speaker: claire
北侧的门通往办公室外廊。
# returnToMap: gate
-> DONE

=== lr_exit_glass_entry ===
# speaker: claire
沿着碎窗退回翻窗平台。
# returnToMap: entry
-> DONE

=== lr_exit_service_cache ===
{ not has_flag("reveal.supply_cache"):
    ~ set_flag("reveal.supply_cache", true)
    # speaker: claire
    东侧补给间门没上锁，能看到里面红色箱子的一角。
    # returnToMap: supply_cache
    -> DONE
}
# speaker: claire
补给间就在通道东头。
# returnToMap: supply_cache
-> DONE

=== lr_exit_service_gate ===
{ not has_flag("reveal.gate"):
    ~ set_flag("reveal.gate", true)
    # speaker: claire
    楼梯门上去就是办公室外廊。
    # returnToMap: gate
    -> DONE
}
# speaker: claire
楼梯门通往办公室外廊。
# returnToMap: gate
-> DONE

=== lr_exit_service_entry ===
# speaker: claire
铁门那头是翻窗平台。
# returnToMap: entry
-> DONE

=== lr_exit_cache_service ===
# speaker: claire
退回后勤通道。
# returnToMap: service_corridor
-> DONE

=== lr_exit_gate_office ===
~ set_flag("reveal.office", true)
# speaker: claire
办公室木门已经没人挡着了。
# returnToMap: office
-> DONE

=== lr_exit_gate_store ===
~ set_flag("reveal.store", true)
# speaker: claire
保管室铁门大开。
# returnToMap: store
-> DONE

=== lr_exit_gate_maint ===
~ set_flag("reveal.maint_duct", true)
{ not has_flag("event.maint_crossed") && get_hp() < 21:
    # speaker: claire
    # mood: injured
    维修梯下的管道布满锈刺，以现在的体力爬不过去，至少要 21 HP。
    -> DONE
}
# speaker: claire
左侧维修梯通往一条窄管道，能绕到保管室后面。
# returnToMap: maint_duct
-> DONE

=== lr_exit_gate_service ===
# speaker: claire
从楼梯口退回后勤通道。
# returnToMap: service_corridor
-> DONE

=== lr_exit_gate_glass ===
# speaker: claire
从走廊口退回碎玻璃近路。
# returnToMap: short_glass
-> DONE

=== lr_exit_maint_store ===
{ not has_flag("reveal.store"):
    ~ set_flag("reveal.store", true)
    # speaker: claire
    掀开管道尽头的铁栅，下面就是证物保管室的墙角。
    # returnToMap: store
    -> DONE
}
# speaker: claire
铁栅下面就是保管室。
# returnToMap: store
-> DONE

=== lr_exit_maint_gate ===
# speaker: claire
顺着维修梯退回外廊。
# returnToMap: gate
-> DONE

=== lr_exit_office_spade ===
# speaker: claire
黑桃门的门闩拉开了，穿过去就是中央大厅。
# returnToMap: hall
-> DONE

=== lr_exit_office_gate ===
# speaker: claire
从木门退回办公室外廊。
# returnToMap: gate
-> DONE

=== lr_exit_store_dark ===
{ not has_flag("reveal.dark"):
    ~ set_flag("reveal.dark", true)
    # speaker: claire
    铁皮柜后面有一扇亮着红灯的门，是暗房。
    # returnToMap: dark
    -> DONE
}
# speaker: claire
暗房红灯门就在柜子后面。
# returnToMap: dark
-> DONE

=== lr_exit_store_gate ===
# speaker: claire
从正门退回办公室外廊。
# returnToMap: gate
-> DONE

=== lr_exit_store_maint ===
# speaker: claire
钻回墙角的维修口。
# returnToMap: maint_duct
-> DONE

=== lr_exit_dark_store ===
# speaker: claire
掀开门帘回到保管室。
# returnToMap: store
-> DONE

=== lr_maze_switchroom_service_corridor ===
~ set_flag("reveal.service_corridor", true)
# speaker: claire
检修门通向后勤通道。
# returnToMap: service_corridor
-> DONE

=== lr_maze_switchroom_supply_cache ===
~ set_flag("reveal.supply_cache", true)
# speaker: claire
检修门通向后勤补给间。
# returnToMap: supply_cache
-> DONE

=== lr_maze_gate_supply_cache ===
~ set_flag("reveal.supply_cache", true)
# speaker: claire
检修门通向后勤补给间。
# returnToMap: supply_cache
-> DONE

=== lr_maze_gate_entry ===
~ set_flag("reveal.entry", true)
# speaker: claire
检修门通向翻窗平台。
# returnToMap: entry
-> DONE

=== lr_scout ===
# speaker: claire
本次封锁通行顺序：
{
- has_flag("maze.first_cache"):
    补给间 → {has_flag("maze.last_power"):后勤通道 → 配电室|配电室 → 后勤通道} → 办公室外廊。
- has_flag("maze.first_power"):
    配电室 → {has_flag("maze.loop"):后勤通道 → 补给间|补给间 → 后勤通道} → 办公室外廊。
- else:
    后勤通道 → {has_flag("maze.loop"):配电室 → 补给间|补给间 → 配电室} → 办公室外廊。
}
{ not has_flag("event.cache_looted"):
    补给单上写着：{has_flag("maze.first_power"):红箱装了三发手枪弹和一发霰弹，适合近身突围。|红箱装了五发手枪弹，适合在远处清路。}
}
{ has_flag("maze.scouted"):
    # speaker: claire
    外廊有两名感染者和一名投掷手。{has_flag("maze.guarded") && not has_flag("maze.secured"):工程箱还有伏兵。}{has_flag("maze.trap"):配电室的工程箱漏电。|配电室的工程箱完好。}
    -> DONE
}
{ has_flag("maze.spent"):
    保险座已经空了。
    -> DONE
}
# speaker: claire
保险丝只剩一枚，接哪一路？
* [接监控，确认敌情与工程箱状态]
    ~ set_flag("maze.spent", true)
    ~ set_flag("maze.scouted", true)
    # speaker: claire
    两名感染者堵在外廊，后方还有投掷手。{has_flag("maze.guarded"):工程箱还有伏兵。}{has_flag("maze.trap"):工程箱外壳带电，碰它要损失 8 体力。|配电室的工程箱可以安全打开。}
    -> DONE
* [接急救柜，取一瓶喷雾]
    ~ set_flag("maze.spent", true)
    ~ add_item("first_aid_spray", 1)
    柜门弹开了。
    -> DONE
* [接门禁，打通平台直达办公室外廊的捷径]
    ~ set_flag("maze.spent", true)
    ~ set_flag("maze.shortcut", true)
    ~ set_flag("reveal.gate", true)
    门锁跳到绿色。可以直达外廊了。
    -> DONE
+ [先留着]
    看完附近的房间再决定。
-> DONE

=== lr_lockbox ===
{ has_flag("maze.guarded") && not has_flag("maze.secured"):
    # speaker: claire
    投掷手守着工程箱。飞斧两秒后落下，损失 35 体力。门边有整备台，也可以绕去黑桃门交记录。
    + [迎战，清除工程箱旁的威胁]
        { not has_flag("maze.kit"):
            ~ set_flag("maze.kit", true)
            ~ add_item("portable_barrier", 1)
        }
        # combat: preset:enc_power
        先把它引出来！
        -> DONE
    + [退出，保留弹药]
        暂时不碰箱子。
        -> DONE
}
{ has_flag("maze.looted"):
    箱子空了。
    -> DONE
}
{ has_flag("maze.trap") && get_hp() <= 8:
    蓝白电弧贴着锁扣乱跳。我撑不住这一下。
    -> DONE
}
# speaker: claire
{not has_flag("maze.kit"):箱内有可折叠路障，占用四格。}{has_flag("maze.trap"):外壳带电，强开要付出 8 体力，夹层还有两发霰弹。|封条没有烧焦，箱底还有四发手枪弹。}
* [取出装备]
    ~ set_flag("maze.looted", true)
    { has_flag("maze.trap"):
        ~ damage_hp(8)
        ~ combat_add_ammo("shotgun", 2)
    - else:
        ~ combat_add_ammo("pistol", 4)
    }
    { not has_flag("maze.kit"):
        ~ add_item("portable_barrier", 1)
    }
    补给收好了。
    -> DONE
+ [暂时离开]
    先记住位置。
-> DONE

=== lr_maze_entry_gate ===
~ set_flag("reveal.gate", true)
# speaker: claire
推开防火门，前面就是外廊。
# returnToMap: gate
-> DONE

=== lr_maze_service_corridor_switchroom ===
~ set_flag("reveal.switchroom", true)
# speaker: claire
推开防火门，前面就是配电室。
# returnToMap: switchroom
-> DONE

=== lr_maze_supply_cache_switchroom ===
~ set_flag("reveal.switchroom", true)
# speaker: claire
推开防火门，前面就是配电室。
# returnToMap: switchroom
-> DONE

=== lr_maze_supply_cache_gate ===
~ set_flag("reveal.gate", true)
# speaker: claire
推开防火门，前面就是外廊。
# returnToMap: gate
-> DONE

=== lr_power_win ===
~ set_flag("maze.secured", true)
# speaker: claire
最后一把斧头滑进铁架底下。现在可以检查工程箱了。
-> DONE

=== lr_power_flee ===
# speaker: claire
我退回了门边。可以改道，或者等补给充足再试。
-> DONE

=== lr_exit_entry_supply_cache ===
~ set_flag("reveal.supply_cache", true)
# speaker: claire
门上的应急灯亮着，通往后勤补给间。
# returnToMap: supply_cache
-> DONE

=== lr_exit_supply_cache_entry ===
~ set_flag("reveal.entry", true)
# speaker: claire
门上的应急灯亮着，通往翻窗平台。
# returnToMap: entry
-> DONE

=== lr_exit_entry_switchroom ===
~ set_flag("reveal.switchroom", true)
# speaker: claire
门上的应急灯亮着，通往备用配电室。
# returnToMap: switchroom
-> DONE

=== lr_exit_switchroom_entry ===
~ set_flag("reveal.entry", true)
# speaker: claire
门上的应急灯亮着，通往翻窗平台。
# returnToMap: entry
-> DONE

=== lr_exit_switchroom_gate ===
~ set_flag("reveal.gate", true)
# speaker: claire
门上的应急灯亮着，通往办公室外廊。
# returnToMap: gate
-> DONE

=== lr_exit_gate_switchroom ===
~ set_flag("reveal.switchroom", true)
# speaker: claire
门上的应急灯亮着，通往备用配电室。
# returnToMap: switchroom
-> DONE
