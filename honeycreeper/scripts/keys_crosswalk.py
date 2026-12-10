import sys
import pandas as pd

######################################
"""PATHS AND CORRECTED NOMENCLATURE"""
######################################

PATH_SPECIES = "data/curated/species_universe.csv"
PATH_AVOTREX = "data/raw/Avotrex_traits_v1.csv"
PATH_AVONET = "data/raw/DB_Avonet_BirdLife.csv"
PATH_OUTPUT = "data/curated/crosswalk.csv"

CORRECTIONS_AVO = {
    "Manucerthia_mana": "Loxops_mana", # ʻalawī, AVONET uses Manucerthia
    "Hemignathus_upupirostris": "Akialoa_upupirostris" # ʻakialoa, AVOTREX uses Hemignathus
}

CORRECTIONS_TREE = {
    "Drepanis_coccinea": "Vestiaria_coccinea", # ʻiʻiwi, tree uses Drepanis
    "Himatione_fraithii": "Himatione_fraithi" # Campana 2026 typo
}

LUMPED = {
    "Paroreomyza_montana_montana": "Paroreomyza_montana (lumped)" # Reuse AVONET row
}

COLUMNS = ["my_key", "tree_name", "avonet_key", "avotrex_key", "note"]

##########################
"""DATA TRANSFORMATIONS"""
##########################

def resolve_conflict(key, avonet_sp, avotrex_sp):
    """
    Resolves a single row for the crosswalk dataset: 
    - picks the key, records spelling differences
    """

    my_key = CORRECTIONS_AVO.get(key, key)

    # Determine original keys in each source
    avonet_key = key if key in avonet_sp else None
    avotrex_key = key if key in avotrex_sp else None

    # Canonicalize lumped row(s) due to combined subspecies in AVONET
    if my_key in LUMPED:
        avonet_key, note = LUMPED[my_key], "reuses the single 'montana' row from AVONET"

    elif my_key != key:
        note = "corrected name differs from source"
    else:
        note = ""

    tree_name = CORRECTIONS_TREE.get(my_key, "") # Fallback to empty string if tree uses the same key

    return {
        "my_key": my_key,
        "tree_name": tree_name,
        "avonet_key": avonet_key,
        "avotrex_key": avotrex_key,
        "note": note
    }

def main():
    species_universe = pd.read_csv(PATH_SPECIES, encoding = "utf-8-sig") # encoding is important due to 'okina
    avonet_sp = set(pd.read_csv(PATH_AVONET, encoding = "utf-8-sig").species) # raw extant keys
    avotrex_sp = set(pd.read_csv(PATH_AVOTREX, encoding = "utf-8-sig").species) # raw extinct keys

    df_crosswalk = pd.DataFrame([resolve_conflict(key, avonet_sp, avotrex_sp) for key in species_universe.key], columns = COLUMNS)

    # AI-SUGGESTED VERIFICATION: For summary of species sources across raw datasets 
    in_avonet  = [k for k in species_universe.key if k in avonet_sp]
    in_avotrex = [k for k in species_universe.key if k in avotrex_sp]
    in_both    = [k for k in species_universe.key if k in avonet_sp and k in avotrex_sp]
    in_neither = [k for k in species_universe.key if k not in avonet_sp and k not in avotrex_sp]
    
    print(f"Total lineages: {len(df_crosswalk)}")
    print(f"{len(in_avonet) - len(in_both)} exist in AVONET only.")
    print(f"{len(in_avotrex) - len(in_both)} exist in AVOTREX only.")
    print(f"{len(in_both)} exist in both.")
    print(f"{len(in_neither)} exists in neither (hand-keyed row due to being lumped in AVONET)")
    print(f"canonical renames: {df_crosswalk.loc[df_crosswalk.note == 'corrected name differs from source', 'my_key'].tolist()}")

    if not df_crosswalk.my_key.is_unique:
        print("Warning: Duplicate corrected key entries found in species crosswalk.")
        sys.exit(1)
    if in_both:
        print(f"Species present in both AVONET and AVOTREX: {in_both}")
    if set(in_neither) != set(LUMPED.keys()):
        print(f"Warning: Species in neither AVONET nor AVOTREX do not match expected lumped species: {in_neither}")
        sys.exit(1)

    df_crosswalk.to_csv(PATH_OUTPUT, index = False, encoding = "utf-8-sig")


if __name__ == "__main__":
    main()


