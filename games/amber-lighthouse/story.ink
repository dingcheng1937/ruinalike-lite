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

=== lh_init ===
~ start_quest("lh_relight_beacon")
# speaker: keeper
克莱尔，主灯在浓雾中熄灭了！我把铁闸钥匙留在石堤石墩旁，务必赶在涨潮前重启灯塔。
-> DONE

=== lh_act_keeper_key ===
{ has_flag("event.lh_gate_key_taken"):
    # speaker: claire
    钥匙盒已经空了。
    -> DONE
}
~ set_flag("event.lh_gate_key_taken", true)
~ add_item("lh_gate_key", 1)
# speaker: claire
从留言盒取出黄铜铁闸钥匙，可以打开通往旧艇库的栅门了。
-> DONE

=== lh_act_pier_gate ===
{ has_flag("unlock.lh_pier_gate"):
    ~ set_flag("world.lh_reveal_boathouse", true)
    # speaker: claire
    铁栅门已经敞开，平面图上可直接前往旧艇库。
    # returnToMap: lh_boathouse
    -> DONE
}
{ has_item("lh_gate_key", 1):
    ~ set_flag("unlock.lh_pier_gate", true)
    ~ set_flag("world.lh_reveal_boathouse", true)
    ~ complete_objective("lh_relight_beacon", "lh_obj_pier")
    ~ start_objective("lh_relight_beacon", "lh_obj_lantern")
    # flash: amber
    # speaker: claire
    铁闸钥匙拧开铜锁！通往旧艇库的通道已在地图上显现。
    # returnToMap: lh_boathouse
    -> DONE
}
# speaker: claire
铁栅门上着重锁，先查看石堤左侧的守塔人留言盒。
-> DONE

=== lh_act_pier_ladder ===
{ has_flag("unlock.lh_dock_shortcut"):
    # speaker: claire
    海崖应急侧梯已经放好，可一步直上值班塔室。
    # returnToMap: lh_watchroom
    -> DONE
}
# speaker: claire
侧梯收在高处的平台边缘，需要从值班塔室那一侧松开绞盘。
-> DONE

=== lh_act_oil_can ===
{ has_flag("event.lh_oil_taken"):
    # speaker: claire
    油桶架上没有多余灯油了。
    -> DONE
}
~ set_flag("event.lh_oil_taken", true)
~ add_item("lh_oil_can", 1)
# speaker: claire
拿到一壶清澈鲸油，再去地窖找能点火的工具。
-> DONE

=== lh_act_to_cellar ===
~ set_flag("world.lh_reveal_cellar", true)
# speaker: claire
推开矮门，在平面图上标出通往潮汐地窖的石道。
# returnToMap: lh_cellar
-> DONE

=== lh_act_back_pier ===
# speaker: claire
沿通道返回雾港石堤。
# returnToMap: lh_pier
-> DONE

=== lh_act_flint ===
{ has_flag("event.lh_flint_taken"):
    # speaker: claire
    工作台已搜查完毕。
    -> DONE
}
~ set_flag("event.lh_flint_taken", true)
~ add_item("lh_flint_striker", 1)
# speaker: claire
取得防水黄铜打火石！打开随身证物箱，将它与鲸油壶组合成风暴提灯。
-> DONE

=== lh_combine_lantern ===
{ has_flag("event.lh_lantern_crafted"):
    # speaker: claire
    风暴提灯已经稳稳点亮。
    -> DONE
}
{ has_item("lh_oil_can", 1) and has_item("lh_flint_striker", 1):
    ~ remove_item("lh_oil_can", 1)
    ~ remove_item("lh_flint_striker", 1)
    ~ add_item("lh_storm_lantern", 1)
    ~ set_flag("event.lh_lantern_crafted", true)
    # flash: amber
    # speaker: claire
    清亮火苗在风暴玻璃罩内燃起——现在可以照亮通往值班塔室的漆黑石阶了。
    -> DONE
}
# speaker: claire
还缺少鲸油壶或打火石。
-> DONE

=== lh_act_dark_stairs ===
{ has_flag("unlock.lh_dark_stairs"):
    ~ set_flag("world.lh_reveal_watchroom", true)
    # speaker: claire
    阶梯已经被提灯照亮，可直登值班塔室。
    # returnToMap: lh_watchroom
    -> DONE
}
{ has_item("lh_storm_lantern", 1):
    ~ set_flag("unlock.lh_dark_stairs", true)
    ~ set_flag("world.lh_reveal_watchroom", true)
    ~ complete_objective("lh_relight_beacon", "lh_obj_lantern")
    ~ start_objective("lh_relight_beacon", "lh_obj_gear")
    # flash: amber
    # speaker: claire
    提灯暖光驱散阶梯黑雾！值班塔室的路径已在平面图亮起。
    # returnToMap: lh_watchroom
    -> DONE
}
# speaker: claire
盘旋石阶漆黑一片，必须先在随身证物箱组合「鲸油壶 + 打火石」点亮提灯。
-> DONE

=== lh_act_back_boathouse ===
# speaker: claire
折返旧艇库。
# returnToMap: lh_boathouse
-> DONE

=== lh_act_brass_gear ===
{ has_flag("event.lh_gear_taken"):
    # speaker: claire
    齿轮工作台已经清空。
    -> DONE
}
~ set_flag("event.lh_gear_taken", true)
~ add_item("lh_brass_gear", 1)
# speaker: claire
拿下备用的菲涅尔黄铜齿轮，顺便把窗边的应急侧梯放下去打通捷径。
-> DONE

=== lh_act_dock_shortcut ===
{ has_flag("unlock.lh_dock_shortcut"):
    # speaker: claire
    海崖捷径侧梯早已垂下，一步直返雾港石堤。
    # returnToMap: lh_pier
    -> DONE
}
~ set_flag("unlock.lh_dock_shortcut", true)
~ add_flag("phase.lh_shortcuts", 1)
# flash: amber
# speaker: claire
松开绞盘！应急侧梯垂落到雾港石堤旁，捷径已全面贯通。
# returnToMap: lh_pier
-> DONE

=== lh_act_tower_hatch ===
{ has_flag("unlock.lh_tower_hatch"):
    ~ set_flag("world.lh_reveal_top", true)
    # speaker: claire
    塔顶舱口敞开着，平面图可直达灯塔顶层。
    # returnToMap: lh_lantern_top
    -> DONE
}
{ has_item("lh_brass_gear", 1):
    ~ set_flag("unlock.lh_tower_hatch", true)
    ~ set_flag("world.lh_reveal_top", true)
    ~ complete_objective("lh_relight_beacon", "lh_obj_gear")
    ~ start_objective("lh_relight_beacon", "lh_obj_beacon")
    # flash: amber
    # speaker: claire
    握紧黄铜齿轮爬上维修舱口，准备在塔顶重启琥珀主灯！
    # returnToMap: lh_lantern_top
    -> DONE
}
# speaker: claire
上去之前别忘了拿取工作台上的菲涅尔黄铜齿轮。
-> DONE

=== lh_act_back_cellar ===
# speaker: claire
沿盘旋石阶回到潮汐地窖。
# returnToMap: lh_cellar
-> DONE

=== lh_act_ignite_beacon ===
{ has_flag("event.lh_beacon_lit"):
    # speaker: claire
    琥珀灯塔正在稳定旋转发光。
    -> DONE
}
{ has_item("lh_brass_gear", 1) and has_item("lh_storm_lantern", 1):
    ~ remove_item("lh_brass_gear", 1)
    ~ set_flag("event.lh_beacon_lit", true)
    ~ complete_objective("lh_relight_beacon", "lh_obj_beacon")
    ~ complete_quest("lh_relight_beacon")
    # flash: white
    # titleCard: 琥珀光柱重燃 ;; 琥珀灯塔 · 雾夜复明 ;; 5 房间海港探索闭环达成
    # speaker: claire
    卡入黄铜齿轮并用风暴提灯引燃灯芯！金色的琥珀光束骤然刺破浓雾，照亮了整片海湾。
    -> DONE
}
# speaker: claire
重启主灯需要同时具备菲涅尔黄铜齿轮与点亮的风暴提灯。
-> DONE

=== lh_act_back_watchroom ===
# speaker: claire
顺着维修爬梯回到值班塔室。
# returnToMap: lh_watchroom
-> DONE
