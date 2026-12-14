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
EXTERNAL has_file(id)
EXTERNAL unlock_file(id)
EXTERNAL get_hp()
EXTERNAL damage_hp(n)
EXTERNAL heal_hp(n)

INCLUDE ink/main_hall.ink
INCLUDE ink/east_1f.ink
INCLUDE ink/west_1f.ink
INCLUDE ink/upper_floors.ink

=== rpd_p_use_first_aid ===
{ get_hp() >= 100:
    # speaker: leon
    现在伤势处于良好状态，不必浪费这瓶急救喷雾。
    -> DONE
}
~ remove_item("first_aid_spray", 1)
~ heal_hp(55)
# speaker: leon
喷上清凉的急救喷雾，伤口迅速止痛收敛，呼吸重新平稳下来。
-> DONE

=== rpd_p_combine_detonator ===
~ remove_item("electronic_gadget", 1)
~ remove_item("battery_9v", 1)
~ add_item("c4_detonator", 1)
~ complete_objective("rpd_p_three_medallions", "obj_upper_tools")
~ start_objective("rpd_p_three_medallions", "obj_medallions")
# flash: amber
# speaker: leon
将 9V 电池卡入电子装置侧槽，指示灯瞬间亮起——完整的 C4 引爆器组装成功！
-> DONE
