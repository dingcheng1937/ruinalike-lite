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

INCLUDE ink/main_hall.ink
INCLUDE ink/east_1f.ink
INCLUDE ink/west_1f.ink

=== rpd_p_use_first_aid ===
{ get_hp() >= 100:
    # speaker: claire
    体力状态还很充足，这罐急救喷雾先留着应对更危险的走廊。
    -> DONE
}
~ remove_item("first_aid_spray", 1)
~ heal_hp(60)
# flash: amber
# speaker: claire
按下喷嘴让清凉药雾覆盖伤口——疼痛迅速褪去（恢复 +60 HP）。
-> DONE

=== rpd_p_use_green_herb ===
{ get_hp() >= 100:
    # speaker: claire
    现在没有受伤，绿色草药不如留着和红色草药调配。
    -> DONE
}
~ remove_item("green_herb", 1)
~ heal_hp(30)
# flash: amber
# speaker: claire
碾碎绿色草叶敷在擦伤处，呼吸明显顺畅了些（恢复 +30 HP）。
-> DONE

=== rpd_p_use_mixed_herb ===
{ get_hp() >= 100:
    # speaker: claire
    体力已是最佳状态，这瓶红绿混合草药还是留到紧要关头。
    -> DONE
}
~ remove_item("mixed_herb", 1)
~ heal_hp(100)
# flash: amber
# speaker: claire
服下调配好的红绿混合草药，疲惫与伤痛一扫而空（体力全满）。
-> DONE

=== rpd_p_combine_mixed_herb ===
{ has_item("green_herb", 1) and has_item("red_herb", 1):
    ~ remove_item("green_herb", 1)
    ~ remove_item("red_herb", 1)
    ~ add_item("mixed_herb", 1)
    # flash: amber
    # speaker: claire
    将绿草叶与红草药按比例揉合装入药瓶，制成了一瓶强效【红绿混合草药】！
    -> DONE
}
# speaker: claire
调配混合草药需要同时持有绿色草药与红色草药。
-> DONE
