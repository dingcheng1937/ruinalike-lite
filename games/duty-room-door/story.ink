EXTERNAL has_flag(path)
EXTERNAL set_flag(path, val)
EXTERNAL add_flag(path, delta)
EXTERNAL unlock_file(id)
EXTERNAL start_quest(id)
EXTERNAL start_objective(questId, objId)
EXTERNAL complete_objective(questId, objId)
EXTERNAL complete_quest(id)

=== duty_init ===
~ start_quest("duty_escape")
~ start_objective("duty_escape", "duty_obj_return")
# speaker: hero
夜班刚开始，值班室的门就反锁了。桌上有一份档案，也许写着门闩的用法。
-> DONE

=== duty_act_read_file ===
{ has_flag("event.duty_file_read"):
    # speaker: hero
    这份档案已经收录过了，线索没有变化。
    -> DONE
}
~ set_flag("event.duty_file_read", true)
~ add_flag("phase.duty_file_reads", 1)
~ unlock_file("file_duty_log")
# flash: amber
# speaker: hero
档案写着：封条的标签朝上时，拨开门闩即可开门。线索已收录。
-> DONE

=== duty_act_gate ===
{ has_flag("unlock.duty_gate"):
    # speaker: hero
    门已经开了，档案间就在门后。
    # returnToMap: duty_archive
    -> DONE
}
{ has_flag("event.duty_file_read"):
    ~ set_flag("unlock.duty_gate", true)
    ~ set_flag("world.reveal_archive", true)
    # flash: amber
    # speaker: hero
    按档案里的标签提示拨开门闩，门开了，档案间出现在地图上。
    # returnToMap: duty_archive
    -> DONE
}
# speaker: hero
门闩卡得很死，先读桌上的值班档案找线索。
-> DONE

=== duty_act_to_corridor ===
# speaker: hero
穿过档案间，走廊里只有应急灯在闪。
# returnToMap: duty_corridor
-> DONE

=== duty_act_shortcut ===
{ has_flag("unlock.duty_shortcut"):
    # speaker: hero
    近道已经敞开，直接回值班室。
    # returnToMap: duty_room
    -> DONE
}
{ has_flag("unlock.duty_gate"):
    ~ set_flag("unlock.duty_shortcut", true)
    ~ add_flag("phase.duty_shortcuts", 1)
    ~ complete_objective("duty_escape", "duty_obj_return")
    ~ complete_quest("duty_escape")
    # flash: blue
    # speaker: hero
    掀起档案架后的检修板，一条回值班室的近道露了出来。
    # returnToMap: duty_room
    -> DONE
}
# speaker: hero
档案间里暂时看不出近道，先把正门打开再说。
-> DONE

=== duty_act_back_archive ===
# speaker: hero
沿走廊返回档案间。
# returnToMap: duty_archive
-> DONE
