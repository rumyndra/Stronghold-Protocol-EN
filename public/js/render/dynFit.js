// [CUSTOM 2026-11-28] (owner: "l2d's noticeably shrink after being loaded"; "compare the normal art and the l2d art, and see
// whats the difference, reverse engineer the difference") where an animated illustration lands against its still
// picture, measured: each of the install's 85 animations was drawn over its still picture in the same box and the two
// registered (SIFT features, RANSAC similarity — scratch tooling, not shipped). Most land within 1–2 % of the picture
// (the game frames an animation as its picture), 14 were 3–28 % off (年 / 令 / 异客 精英二, 魅影 sale#4 …) — render/
// dynIllust.js dynBox reads their placement off, the reason not known. These are put back on the picture (the ones
// within 0.8 % and 0.4 % are left alone; 临光 精英二 measured unreliably and is left alone too): the animation as drawn maps a point u of the box
// (0–1, from its top left) to s·u + [cx, cy]; render/dynIllust.js draws it at (u − [cx, cy]) / s instead.
// Keyed by the animation's folder (dyn.skel's directory). [ASSUMED] measured on one install; re-measure after a data update.

/** @type { [folder: string]: [number, number, number] } [s, cx, cy] */
export const DYN_FIT = {
  char_003_kalts_boc_6: [1.0084, -0.0032, -0.0007],
  char_003_kalts_sale_14: [0.9595, 0.0319, 0.0149],
  char_1012_skadi2_2: [0.9987, 0.0044, -0.0066],
  char_1012_skadi2_boc_4: [1.0435, -0.0263, -0.0138],
  char_1012_skadi2_iteration_2: [0.9869, 0.0103, 0.0013],
  char_1013_chen2_2: [0.9917, 0.0062, -0.0022],
  char_1013_chen2_boc_6: [1.0096, -0.0057, -0.0043],
  char_1013_chen2_summer_20: [0.9899, 0.0048, 0.0029],
  char_1014_nearl2_epoque_17: [0.9685, -0.0015, -0.0124],
  char_1016_agoat2_2: [1.0293, -0.0115, -0.0193],
  char_1019_siege2_epoque_50: [0.9911, 0.0024, 0.0016],
  char_1020_reed2_epoque_30: [1.0157, -0.0078, -0.005],
  char_1020_reed2_summer_17: [1.0144, -0.0085, -0.0007],
  char_1023_ghost2_2: [1.2366, -0.1481, -0.0761],
  char_1023_ghost2_boc_6: [1.0037, 0.0064, -0.0095],
  char_1026_gvial2_2: [1.0926, -0.0511, -0.0366],
  char_1026_gvial2_summer_12: [1.0112, -0.0029, -0.0107],
  char_1028_texas2_2: [0.9883, 0.0096, 0.0031],
  char_1028_texas2_iteration_1: [1.0103, -0.0051, -0.0067],
  char_1032_excu2_sale_12: [1.0056, -0.0066, -0.0007],
  char_1035_wisdel_2: [1.0087, -0.0009, -0.0087],
  char_1035_wisdel_sale_14: [0.9922, 0.0056, -0.0044],
  char_1038_whitw2_2: [0.995, 0.0049, 0.0022],
  char_1038_whitw2_sale_15: [1.0026, 0.0093, -0.0021],
  char_1041_angel2_2: [1.0104, -0.0032, -0.0055],
  char_1044_hsgma2_2: [0.9868, -0.0061, 0.0035],
  char_1045_svash2_2: [0.9892, 0.0103, 0.0049],
  char_113_cqbw_2: [0.9918, -0.0006, 0.0145],
  char_172_svrash_ambienceSynesthesia_4: [1.0018, 0.0, -0.0049],
  char_2014_nian_2: [1.2788, -0.1256, -0.0897],
  char_2014_nian_cfa_1: [0.9893, 0.0048, 0.0041],
  char_2014_nian_nian_4: [0.9839, 0.0084, 0.005],
  char_2015_dusk_nian_12: [1.0198, -0.0076, -0.0077],
  char_2015_dusk_nian_7: [0.9828, 0.0113, 0.0047],
  char_2023_ling_2: [1.152, -0.0798, -0.059],
  char_2023_ling_ncg_1: [0.9894, -0.0001, 0.0103],
  char_2023_ling_nian_12: [1.0222, -0.0119, -0.0085],
  char_2023_ling_nian_9: [1.2183, -0.1082, -0.08],
  char_2024_chyue_2: [0.9911, 0.0052, 0.0031],
  char_2025_shu_2: [0.9946, 0.0114, -0.0114],
  char_2026_yu_2: [1.0007, -0.0022, 0.0049],
  char_2026_yu_nian_12: [0.9701, 0.0179, 0.0118],
  char_2027_wang_2: [1.0477, -0.0255, -0.0212],
  char_202_demkni_ambienceSynesthesia_7: [0.9652, 0.0119, 0.0143],
  char_249_mlyss_2: [0.987, 0.0151, 0.0108],
  char_249_mlyss_boc_8: [1.0009, 0.0026, -0.0053],
  char_250_phatom_sale_4: [1.2702, -0.1344, -0.081],
  char_322_lmlee_witch_3: [0.9931, 0.0041, 0.0041],
  char_332_archet_sale_14: [0.9906, 0.0108, 0.0122],
  char_350_surtr_ambienceSynesthesia_6: [1.0139, 0.0111, 0.008],
  char_350_surtr_summer_9: [0.9873, 0.0048, 0.0041],
  char_391_rosmon_2: [0.95, -0.0015, 0.0516],
  char_391_rosmon_epoque_17: [0.9602, 0.016, 0.0161],
  char_391_rosmon_sale_16: [0.9873, 0.0054, 0.0034],
  char_4055_bgsnow_wild_7: [0.9908, 0.0036, 0.0048],
  char_4058_pepe_2: [0.9864, 0.0058, 0.0059],
  char_4058_pepe_sightseer_2: [1.0097, -0.0051, -0.0047],
  char_4064_mlynar_epoque_28: [0.9996, -0.0047, 0.0018],
  char_4080_lin_summer_19: [1.0023, -0.0168, -0.0075],
  char_4087_ines_ambienceSynesthesia_5: [0.9932, -0.0004, 0.006],
  char_4087_ines_boc_8: [0.9986, 0.0048, 0.0011],
  char_4116_blkkgt_witch_5: [0.9698, 0.0152, 0.0007],
  char_4132_ascln_iteration_4: [0.9851, 0.0084, 0.0036],
  char_450_necras_summer_20: [0.9957, 0.0055, 0.0057],
  char_472_pasngr_epoque_17: [1.0062, -0.0025, -0.0044],
};

/** The measured correction of an animation record, or null. @param { skel?: string } dyn */
export function dynFit(dyn) {
  const m = typeof dyn?.skel === 'string' ? /([^/]+)\/[^/]+$/.exec(dyn.skel) : null;
  const v = m ? DYN_FIT[m[1]] : null;
  return Array.isArray(v) && v[0] > 0 ? v : null;
}
