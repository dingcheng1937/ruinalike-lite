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

=== fogline_init ===
~ start_quest("fogline_main")
# speaker: hero
雾封山前，站长只给我留了一把钥匙。明早要交停运报告，表格的原因栏已经印好了两个字：天气。
-> DONE

=== fogline_act_take_key ===
{ has_flag("event.key_taken"):
    # speaker: hero
    桌面已经空了。
    -> DONE
}
~ set_flag("event.key_taken", true)
~ add_item("fogline_brass_key", 1)
# speaker: hero
钥匙底下压着半张调度单。末班车发车时间，十八点二十。
-> DONE

=== fogline_act_go_1_2 ===
{ has_flag("unlock.gate_1_2"):
    ~ set_flag("world.reveal_room_2", true)
    # speaker: hero
    门锁已经打开，在平面图上即可前往值班室。
    # returnToMap: fogline_room_2
    -> DONE
}
{ has_item("fogline_brass_key", 1):
    ~ set_flag("unlock.gate_1_2", true)
    ~ set_flag("world.reveal_room_2", true)
    ~ complete_objective("fogline_main", "fogline_obj_unlock")
    ~ start_objective("fogline_main", "fogline_obj_finale")
    # flash: amber
    # speaker: hero
    黄铜门匙咔哒转动，通往值班室 的门道已在地图上标出。
    # returnToMap: fogline_room_2
    -> DONE
}
# speaker: hero
门被黄铜锁死，先在山顶票厅 找找钥匙。
-> DONE

=== fogline_act_go_2_3 ===
~ set_flag("world.reveal_room_3", true)
# speaker: hero
已在平面图标出通往检修棚 的路径。
# returnToMap: fogline_room_3
-> DONE

=== fogline_act_back_2_1 ===
# speaker: hero
准备从原路返回山顶票厅。
# returnToMap: fogline_room_1
-> DONE

=== fogline_act_go_3_4 ===
~ set_flag("world.reveal_room_4", true)
# speaker: hero
已在平面图标出通往信号楼 的路径。
# returnToMap: fogline_room_4
-> DONE

=== fogline_act_back_3_2 ===
# speaker: hero
准备从原路返回值班室。
# returnToMap: fogline_room_2
-> DONE

=== fogline_act_go_4_5 ===
~ set_flag("world.reveal_room_5", true)
# speaker: hero
已在平面图标出通往下行月台 的路径。
# returnToMap: fogline_room_5
-> DONE

=== fogline_act_back_4_3 ===
# speaker: hero
准备从原路返回检修棚。
# returnToMap: fogline_room_3
-> DONE

=== fogline_act_back_5_4 ===
# speaker: hero
准备从原路返回信号楼。
# returnToMap: fogline_room_4
-> DONE

=== fog_ticket ===
同一张车票，两个孔。圆孔是进站，三角孔是退票。日期是今天，票面写着十八点二十。
背面一行铅笔字：车厢空的，让我退什么票？
-> DONE

=== fog_clock ===
时针过六，分针过三两格。下班交接册写着「断电时校时，晚六点十七」。
墙钟与站台共用供电。末班车原定三分钟后出发。
-> DONE

=== fog_wire ===
{ has_flag("event.wire"):
    只剩一只空线轴。
    -> DONE
}
~ set_flag("event.wire", true)
~ add_item("wire", 1)
漆包线两个端头都刚刮过。有人试图修复记录器，还缺备件柜里的陶瓷磁芯。
-> DONE

=== fog_locker ===
{ has_flag("event.core"):
    柜内只剩一块浅色的方印。
    -> DONE
}
# puzzle: preset:locker
[PUZZLE]
-> DONE

=== locker_fail ===
数字窗重新归零。锁边刻着「停电时刻，晚班用二十四小时制」。
-> DONE

=== locker_ok ===
{ has_flag("event.core"):
    备件已取走。
    -> DONE
}
~ set_flag("event.core", true)
~ add_item("core", 1)
陶瓷磁芯上有两道新划痕。把它和铜线在背包里组合，就能修复记录器。
-> DONE

=== make_relay ===
{ has_flag("event.wound"):
    线圈已经绕好。
    -> DONE
}
{ has_item("wire",1) && has_item("core",1):
    ~ remove_item("wire",1)
    ~ remove_item("core",1)
    ~ add_item("relay",1)
    ~ set_flag("event.wound",true)
    铜线沿螺纹绕了十二匝，两端正好卡入触片。把线圈送到信号楼。
}
-> DONE

=== fog_record ===
{ has_flag("event.record"):
    纸带副本已经收好。十八点十七，人工断电。十八点二十六，浓雾封山。
    -> DONE
}
{ not has_item("relay",1):
    纸带最后一行只印了一半。空槽旁的图示画着一只线圈：值班室的铜线绕在检修棚的磁芯上。打开背包就能组合。
    -> DONE
}
~ remove_item("relay",1)
~ set_flag("event.record",true)
# flash: amber
绿灯沿山脊一盏盏亮起来。纸带爬出最后三行。
18 点 16 分。三号塔架拉力越限。
18 点 17 分。值班员手动切断牵引电源，车厢空载。
18 点 26 分。能见度低于十米。
我把纸带撕下，对折，夹进那份印好原因的报告。
-> DONE

=== fog_notice ===
停运通告贴歪了。浆糊底下透出旧字：三号塔架检修延期，维持原班次。
-> DONE

=== fogline_act_finale ===
{ has_flag("event.finale_done"):
    检修车已经离站。
    -> DONE
}
{ has_flag("event.record"):
    ~ set_flag("event.finale_done",true)
    ~ complete_objective("fogline_main","fogline_obj_finale")
    ~ complete_quest("fogline_main")
    # ending: 早了九分钟 ;; 我划掉天气，贴上纸带。值班员在雾来前九分钟拦住了末班车。清晨，三号塔架上挂起了检修旗。
    我把纸带收进内袋，松开制动柄。
    -> DONE
}
没有记录，报告只能写天气。要拉下制动柄吗？
+ [先回去调查]
    信号楼的纸带还在等我。
    -> DONE
+ [带着初报下山]
    ~ set_flag("event.early",true)
    ~ set_flag("event.finale_done",true)
    ~ complete_objective("fogline_main","fogline_obj_finale")
    ~ complete_quest("fogline_main")
    # ending: 雾中签字 ;; 检修车穿出云层。次日，停运原因照印天气。三号塔架的检修日期又往后挪了一格。
    我在初报上签下名字，松开制动柄。
    -> DONE
