import sys
import pandas as pd

###################################################
"""NECESSARY PRE-DEFINED DECISIONS AND CONSTANTS"""
###################################################

PATH_AVOTREX = "data/raw/Avotrex_traits_v1.csv"    # 610 extinct species, worldwide
PATH_AVONET  = "data/raw/DB_Avonet_BirdLife.csv"   # 11,009 extant species
PATH_OUTPUT = "data/curated/species_universe.csv"

GENERA = {"Chlorodrepanis", 
          "Drepanis", 
          "Hemignathus", 
          "Himatione", 
          "Loxioides", 
          "Loxops", 
          "Magumma", 
          "Manucerthia", 
          "Oreomystis", 
          "Palmeria", 
          "Paroreomyza", 
          "Pseudonestor", 
          "Psittirostra", 
          "Telespiza"}

FALSE_EXTANT = {"Hemignathus_affinis": "Maui nukupuu (extinct)", 
                "Hemignathus_hanapepe": "Kauai nukupuu (extinct)", 
                "Loxops_ochraceus": "Maui akepa (extinct)", 
                "Paroreomyza_maculata": "Oahu alauahio (extinct)", 
                "Psittirostra_psittacea": "ouou (extinct)"}

HAND_KEYED = {
    "key": 'Paroreomyza_montana_montana', 
    "common_name": "Lānaʻi ʻalauahio", # Also known by "Lānaʻi creeper"
    "genus": 'Paroreomyza', 
    "origin": "hand-keyed", 
    "avotrex_status": "",
    "display_status": "extinct",
    "note": "Lanai alauahio, subspecies of extant P. montana; AVONET lumps them together",
}

COLUMNS = ["key", "common_name", "genus", "origin", "avotrex_status", "display_status", "note"]

########################################
"""DATA LOADING AND FILTERING METHODS"""
########################################

def load_sources():
    """Loads and returns raw species datasets - not yet related to nodes or edges in the tree"""

    RAW_AVOTREX, RAW_AVONET = (pd.read_csv(PATH_AVOTREX, encoding = "utf-8-sig"), 
                               pd.read_csv(PATH_AVONET, encoding = "utf-8-sig"))
    return RAW_AVOTREX, RAW_AVONET


def filter_data(avotrex, avonet):
    """Filters both species datasets to Hawaiian honeycreepers"""

    # Filter AVOTREX dataset to Hawaiian rows by matching family and archipelago
    extinct = avotrex[(avotrex.family == "Fringillidae") # Finches (Hawaiian honeycreepers are descendants of finches)
                      & (avotrex.archipelago == "Hawaiian_Islands")]

    # AVONET is more easily filtered by genus as it has no archipelago field
    extant = avonet[avonet.genus.isin(GENERA)]

    return extinct, extant


def generate_row(origin, species, avotrex_status, display_status, note = ""):
    """Generates a single row for species_universe.csv; note adds context for status reasoning"""

    return {
            "key": species, 
            "common_name": "", 
            "genus": species.split("_")[0], 
            "origin": origin,
            "avotrex_status": avotrex_status, 
            "display_status": display_status, 
            "note": note
            }


def reconcile(extinct, extant):
    """
    Stacks extinct sp. from AVOTREX with extant sp. from AVONET.
    Returns: a pandas DataFrame with the columns in COLUMNS
    
    display_status does not list year, only the extinction status among:
    - "extant"
    - "extinct"
    - "prehistoric"
    """

    rows = []

    # Add AVOTREX data for extinct and prehistoric species based on IUCN status
    for _, row in extinct.iterrows():
        rows.append(generate_row("AVOTREX", row.species, row.status, 
                                 "prehistoric" if row.status == "EP" else "extinct"))

    # Add AVONET data for extant species
    for _, row in extant.iterrows():
        if (row.species in FALSE_EXTANT):
            rows.append(generate_row("AVONET", row.species, "", "extinct",
                                     FALSE_EXTANT[row.species]))

        else:
            rows.append(generate_row("AVONET", row.species, "", "extant"))

    rows.append(dict(HAND_KEYED)) # Add Lānaʻi ʻalauahio / Lānaʻi creeper
    return pd.DataFrame(rows, columns = COLUMNS)


def main():
    avotrex, avonet = load_sources()
    extinct, extant = filter_data(avotrex, avonet)

    # Supplied by AI: Test the filtered datasets
    print('AVOTREX honeycreepers:', len(extinct), extinct.status.value_counts().to_dict())
    print('AVONET  honeycreepers:', len(extant))
    print('GENERA used:', sorted(GENERA))

    universe = reconcile(extinct, extant)
    counts = universe.display_status.value_counts().to_dict() # Count species by display status
    print('display_status:', counts, '| total:', len(universe))

    # AI-suggested hard gate: these numbers must match
    if len(universe) != 61 or counts != {'extant': 17, 'extinct': 23, 'prehistoric': 21}:
        print('MISMATCH: expected 61 rows = 17 extant / 23 extinct / 21 prehistoric')
        sys.exit(1)

    universe.sort_values("key", inplace = True) # Sort by key (taxonomic name) for final dataset
    universe.to_csv(PATH_OUTPUT, index = False)
    print(f"Saved {len(universe)} species to {PATH_OUTPUT}")
        
if __name__ == '__main__':
    main()