#!/usr/bin/env python3
"""Add Korean-translated CPS1 romsets to the FBNeo source tree before compiling.

The EmulatorJS FBNeo fork ships a pre-generated src/dep/generated/driverlist.h and
`make clean` keeps it, so the driver has to be registered there as well as in the
driver source.  This adds the DsNo Korean translation of Dai Makai-Mura
(`daimakaik`, roms dmk_*) next to the official `daimakai` driver.

Usage: fbneo-korean.py <fbneo source root>
"""
import pathlib
import sys

ROMDESC = '''static struct BurnRomInfo DaimakaikRomDesc[] = {
	{ "dmk_38.12f",        0x020000, 0xc970babe, BRF_ESS | BRF_PRG | CPS1_68K_PROGRAM_BYTESWAP },
	{ "dmk_39.12h",        0x020000, 0x5441a3e1, BRF_ESS | BRF_PRG | CPS1_68K_PROGRAM_BYTESWAP },
	{ "dmk_40.13f",        0x020000, 0x0d559369, BRF_ESS | BRF_PRG | CPS1_68K_PROGRAM_BYTESWAP },
	{ "dmk_41.13h",        0x020000, 0x9a5eae6f, BRF_ESS | BRF_PRG | CPS1_68K_PROGRAM_BYTESWAP },
	{ "dm_33.10f",         0x020000, 0x384d60c4, BRF_ESS | BRF_PRG | CPS1_68K_PROGRAM_BYTESWAP },
	{ "dm_34.10h",         0x020000, 0x19abe30f, BRF_ESS | BRF_PRG | CPS1_68K_PROGRAM_BYTESWAP },
	{ "dm_35.11f",         0x020000, 0xc04b85c8, BRF_ESS | BRF_PRG | CPS1_68K_PROGRAM_BYTESWAP },
	{ "dm_36.11h",         0x020000, 0x89be83de, BRF_ESS | BRF_PRG | CPS1_68K_PROGRAM_BYTESWAP },

	{ "dmk_02.4b",         0x020000, 0x9b7a9e4d, BRF_GRA | CPS1_TILES },
	{ "dmk_01.4a",         0x020000, 0xebc2dfb2, BRF_GRA | CPS1_TILES },
	{ "dmk_10.9b",         0x020000, 0xb8dafc20, BRF_GRA | CPS1_TILES },
	{ "dmk_09.9a",         0x020000, 0xb3f98a6a, BRF_GRA | CPS1_TILES },
	{ "dmk_18.5e",         0x020000, 0x0a42999c, BRF_GRA | CPS1_TILES },
	{ "dmk_17.5c",         0x020000, 0xb7256b2c, BRF_GRA | CPS1_TILES },
	{ "dmk_30.8h",         0x020000, 0xa3eedd72, BRF_GRA | CPS1_TILES },
	{ "dmk_29.8f",         0x020000, 0x3399a259, BRF_GRA | CPS1_TILES },
	{ "dm_04.5b",          0x020000, 0xa4f4f8f0, BRF_GRA | CPS1_TILES },
	{ "dm_03.5a",          0x020000, 0xb1033e62, BRF_GRA | CPS1_TILES },
	{ "dm_12.10b",         0x020000, 0x10fdd76a, BRF_GRA | CPS1_TILES },
	{ "dm_11.10a",         0x020000, 0x9040cb04, BRF_GRA | CPS1_TILES },
	{ "dm_20.7e",          0x020000, 0x281d0b3e, BRF_GRA | CPS1_TILES },
	{ "dm_19.7c",          0x020000, 0x2623b52f, BRF_GRA | CPS1_TILES },
	{ "dm_32.9h",          0x020000, 0x99692344, BRF_GRA | CPS1_TILES },
	{ "dm_31.9f",          0x020000, 0x54acb729, BRF_GRA | CPS1_TILES },
	{ "dmk_06.7b",         0x010000, 0xa156a133, BRF_GRA | CPS1_TILES },
	{ "dmk_05.7a",         0x010000, 0xaf5235c1, BRF_GRA | CPS1_TILES },
	{ "dmk_14.11b",        0x010000, 0x973eece6, BRF_GRA | CPS1_TILES },
	{ "dmk_13.11a",        0x010000, 0x03824bc9, BRF_GRA | CPS1_TILES },
	{ "dmk_22.8e",         0x010000, 0x7c0ea715, BRF_GRA | CPS1_TILES },
	{ "dmk_21.8c",         0x010000, 0xd3c0ca93, BRF_GRA | CPS1_TILES },
	{ "dmk_26.10e",        0x010000, 0x2379a091, BRF_GRA | CPS1_TILES },
	{ "dmk_25.10c",        0x010000, 0x2ec40b73, BRF_GRA | CPS1_TILES },
	{ "dm_08.8b",          0x010000, 0xbcc0f28c, BRF_GRA | CPS1_TILES },
	{ "dm_07.8a",          0x010000, 0x2a40166a, BRF_GRA | CPS1_TILES },
	{ "dm_16.12b",         0x010000, 0x20f85c03, BRF_GRA | CPS1_TILES },
	{ "dm_15.12a",         0x010000, 0x8426144b, BRF_GRA | CPS1_TILES },
	{ "dm_24.9e",          0x010000, 0xda088d61, BRF_GRA | CPS1_TILES },
	{ "dm_23.9c",          0x010000, 0x17e11df0, BRF_GRA | CPS1_TILES },
	{ "dm_28.11e",         0x010000, 0xf187ba1c, BRF_GRA | CPS1_TILES },
	{ "dm_27.11c",         0x010000, 0x29f79c78, BRF_GRA | CPS1_TILES },

	{ "37.13c",            0x010000, 0x3692f6e5, BRF_PRG | CPS1_Z80_PROGRAM },

	A_BOARD_PLDS

	{ "dm22a.1a",          0x000117, 0xd4776116, BRF_OPT }, // b-board PLDs
	{ "lwio.12c",          0x000117, 0xad52b90c, BRF_OPT },
};

STD_ROM_PICK(Daimakaik)
STD_ROM_FN(Daimakaik)

'''

DRIVER = '''struct BurnDriver BurnDrvCpsDaimakaik = {
	"daimakaik", "ghouls", NULL, NULL, "1988",
	"Daimakaimura (Korea) (Korean Translation)\\0", NULL, "Capcom", "CPS1",
	L"\\u5927\\u9B54\\u754C\\u6751\\0Daimakaimura (Korea) (Korean Translation)\\0", NULL, NULL, NULL,
	BDF_GAME_WORKING | BDF_CLONE | BDF_HISCORE_SUPPORTED, 2, HARDWARE_CAPCOM_CPS1, GBF_RUNGUN, 0,
	NULL, DaimakaikRomInfo, DaimakaikRomName, NULL, NULL, NULL, NULL, GhoulsInputInfo, DaimakaiDIPInfo,
	DaimakaiInit, DrvExit, Cps1Frame, CpsRedraw, CpsAreaScan,
	&CpsRecalcPal, 0x1000, 384, 224, 4, 3
};

'''


def insert_after(text, anchor, addition, label):
    if addition.split('\n')[0].strip() and addition.split('\n')[0].strip() in text:
        print('already present:', label)
        return text
    i = text.find(anchor)
    if i < 0:
        sys.exit('anchor not found: ' + label)
    i += len(anchor)
    return text[:i] + addition + text[i:]


CONFIG = '\t{ "daimakaik"     , CPS_B_01    , mapper_DM22A , 0, NULL                },\n'


def main():
    root = pathlib.Path(sys.argv[1])
    dcps1 = root / 'src/burn/drv/capcom/d_cps1.cpp'
    drvlist = root / 'src/dep/generated/driverlist.h'

    s = dcps1.read_text(encoding='utf-8', errors='surrogateescape')
    s = insert_after(s, 'STD_ROM_FN(Daimakai)\n\n', ROMDESC, 'DaimakaikRomDesc')
    # ConfigTable entry: without it SetGameConfig() finds no CPS-B id / gfx mapper
    # for the new set name and the game runs with a black screen.
    s = insert_after(
        s, '\t{ "daimakai"      , CPS_B_01    , mapper_DM22A , 0, NULL                },\n',
        CONFIG, 'ConfigTable entry')
    i = s.find('struct BurnDriver BurnDrvCpsDaimakai = {')
    if 'BurnDrvCpsDaimakaik = {' in s:
        print('already present: BurnDrvCpsDaimakaik')
    elif i < 0:
        sys.exit('Daimakai driver not found')
    else:
        end = s.find('};\n\n', i) + len('};\n\n')
        s = s[:end] + DRIVER + s[end:]
    dcps1.write_text(s, encoding='utf-8', errors='surrogateescape')

    t = drvlist.read_text(encoding='utf-8', errors='surrogateescape')
    if 'BurnDrvCpsDaimakaik' not in t:
        t = insert_after(t, 'DRV\t\tBurnDrvCpsDaimakai;\n',
                         'DRV\t\tBurnDrvCpsDaimakaik;\n', 'driverlist declaration')
        t = insert_after(t, '\t&BurnDrvCpsDaimakai,\t\t// Daimakaimura (Japan)\n',
                         '\t&BurnDrvCpsDaimakaik,\t\t// Daimakaimura (Korea) (Korean Translation)\n',
                         'driverlist pDriver')
        t = insert_after(t, '\t{ "daimakai", "capcom/d_cps1.cpp"},\n',
                         '\t{ "daimakaik", "capcom/d_cps1.cpp"},\n', 'driverlist sourcefile')
        drvlist.write_text(t, encoding='utf-8', errors='surrogateescape')
    else:
        print('already present: driverlist entry')
    print('fbneo Korean driver patch applied')


if __name__ == '__main__':
    main()
