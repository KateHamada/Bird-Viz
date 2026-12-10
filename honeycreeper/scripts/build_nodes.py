import os
import sys
import pandas as pd

#############################################################
"""NECESSARY IMPORTS, DECISIONS, EXCEPTIONS, AND CONSTANTS"""
#############################################################

PATH_UNIVERSE = "data/curated/species_universe.csv"
PATH_CROSSWALK = "data/curated/crosswalk.csv"
PATH_AVOTREX = "data/raw/Avotrex_traits_v1.csv"
PATH_AVONET = "data/raw/DB_Avonet_BirdLife.csv"
PATH_TIPS = "data/curated/tree_tips.csv"

PATH_RESEARCH = "data/research/"
PATH_OUTPUT = "data/curated/nodes.csv"

MEASURES = ["wing_length", "tail_length", "tarsus_length", "beak_length_culmen", "beak_depth", "beak_width", "body_mass"]

# Two species have DNA from subfossil bones found in only a few of the trees (compared to all other species)
LOW_QUALITY = {
    "Vangulifer_neophasis": "subfossil bone USNM:PAL:804991",
    "Xestospiza_conica":    "subfossil bone USNM:PAL:804989",
}

# AI-suggested expectations for verification
EXPECTED = {
    "species": 61,
    "display_status": {"extant": 17, "extinct": 23, "prehistoric": 21},
    "avonet_false_extant": 5,
    "dated_extinctions": 23,
    "declared_extinct_2023": 6,
    "year_conflicts": 4,
    "island_conf": {"high": 44, "med": 9, "low": 8},
    "peak_tier": {"rare": 31, "common": 19, "critical": 9, "abundant": 2},
    "beak_kind": {"conical": 21, "straight": 15, "sickle": 13, "decurved": 9, "hooked": 2, "pincer": 1},
    "has_dna": {"yes": 38, "low": 2, "no": 21},
}

# All 32 columns from the proof of concept 
# + two imputation flags to indicate how subfossil species measurements were imputed
COLUMNS = [
    "key", "common_name", "genus", "avotrex_key", "avotrex_status", "avonet_key", "avonet_status",
    "display_status", "extinction_year", "extinction_caveat", "declared_extinct_2023", "peak_tier",
    "peak_cite", "population_estimate", "count_year", "range", "beak_length_culmen", "beak_cite",
    "body_mass", "beak_shape", "notes", "island", "island_conf", "has_dna", "beak_kind",
    "beak_curve_deg", "lower_mand", "beak_width", "beak_depth", "tarsus_length", "wing_length",
    "tail_length", "skin_imputation_type", "body_imputation_type",
]

#######################################
"""FUNCTIONS THAT READ EXISTING DATA"""
#######################################

def read_crosswalk():
    """
    Read the crosswalk CSV as outputted by species_crosswalk.py.
    Ensure the CSV exists (was generated beforehand) and has all necessary columns.
    """

    if not os.path.exists(PATH_CROSSWALK):
        sys.exit(f"ERROR: Could not find crosswalk CSV at {PATH_CROSSWALK}; run species_crosswalk.py first.")

    df_crosswalk = pd.read_csv(PATH_CROSSWALK, encoding = "utf-8-sig", dtype = str, keep_default_na = False)
    not_in_cw = [species for species in ["my_key", "avonet_key", "avotrex_key"] if species not in df_crosswalk.columns]

    if not_in_cw:
        sys.exit(f"ERROR: Missing required columns in crosswalk CSV: {", ".join(not_in_cw)}")

    return df_crosswalk


def read_research(name, cols, nodes):
    """
    Check a given research CSV for omissions or inconsistencies, return relevant dataframe
    """

    path = PATH_RESEARCH + name
    if not os.path.exists(path):
        sys.exit(f"ERROR: Could not find research CSV at {path}")

    df = pd.read_csv(path, encoding = "utf-8-sig", dtype = str, keep_default_na = False)
    missing_keys = [key for key in df.key if key not in nodes.key.tolist()]
    if missing_keys:
        sys.exit(f"ERROR: {name} CSV contains keys not in nodes: {missing_keys}")

    for col in cols:
        if col not in df.columns:
            sys.exit(f"ERROR: {name} CSV is missing required column {col}")

    return df


##################################################
"""FUNCTIONS THAT CHECK OR FILTER EXISTING DATA"""
##################################################


def avonet_status(row):
    """
    Get corrected AVONET status for false extant species
    """

    # Do not correct status for species not in AVONET
    if row.avonet_key == "":
        return ""

    # The display_status column is alreay set to "extinct" for false extant species, let's use that
    if row.display_status == "extinct" and row.origin == "AVONET":
        return "extant (false)"
    return "extant"


def corrected_keys(crosswalk):
    """
    Keys not in any raw source stay as-is
    """

    keys = {}
    for _, row in crosswalk.iterrows():
        for col in ["my_key", "avonet_key", "avotrex_key"]:
            if row[col] != "" and "(lumped)" not in row[col]:
                keys[row[col]] = row["my_key"]

    return keys


def need_filled(df, col):
    """
    Check if a column is blank for a row
    """

    blank_keys = df.key[df[col] == ""].tolist()
    if blank_keys:
        sys.exit(f"ERROR: {col} is blank for {blank_keys}")


###################################
"""FUNCTIONS THAT BUILD NEW DATA"""
###################################


def start_nodes():
    """
    Initialize a skeleton with one row per species
    """

    universe = pd.read_csv(PATH_UNIVERSE, encoding = "utf-8-sig", dtype = str, keep_default_na = False)
    crosswalk = read_crosswalk()

    # Update universe with crosswalk corrections
    universe["key"] = universe.key.replace(corrected_keys(crosswalk))

    # Join universe with crosswalk for avonet_key and avotrex_key columns
    nodes = universe[["key", "origin", "avotrex_status", "display_status"]].merge(
            crosswalk[["my_key", "avonet_key", "avotrex_key"]],
            left_on = "key",
            right_on = "my_key",
            how = "left" # Keep all rows from universe - it is our master list of relevant species
    )

    # Now, we add the columns we can interpret from existing attributes
    nodes["genus"] = nodes["key"].apply(lambda x: x.split("_")[0])
    nodes["avonet_status"] = nodes.apply(avonet_status, axis = 1) # Correct for false extant

    for result, expectation, col in zip(
                                [len(nodes), 
                                nodes["display_status"].value_counts().to_dict(), 
                                int((nodes.avonet_status == "extant (false)").sum())],

                                [EXPECTED["species"], EXPECTED["display_status"], EXPECTED["avonet_false_extant"]],

                                ["species", "display_status", "avonet_status"]
                                ):
        
        if result != expectation:
            sys.exit(f"ERROR: Unexpected number of rows for column {col}: got {result}, expected {expectation}")

    return nodes


def add_names(nodes):
    """
    Add hand-typed names from names.csv
    """

    names = read_research("names.csv", ["key", "common_name", "notes"], nodes)

    #Test that required columns are filled
    for col in ["key", "common_name", "notes"]:
        need_filled(names, col)

    return nodes.merge(names, on = "key", validate = "one_to_one")


def add_measurements(nodes):
    """
    Stack measurements from AVONET and AVOTREX on shared columns
    """

    avonet = pd.read_csv(PATH_AVONET, encoding = "utf-8-sig")
    avotrex = pd.read_csv(PATH_AVOTREX, encoding = "utf-8-sig")

    # We need to correct for the lumped species so both share measurements
    avonet_name = nodes.avonet_key.str.replace(" (lumped)", "", regex = False)
    nodes["lookup"] = nodes.avotrex_key.where(nodes.avotrex_key != "", avonet_name)

    # Filter to only the species that are in the nodes list and add columns for measurements
    extant = avonet[avonet.species.isin(avonet_name)][["species", *MEASURES]].assign(beak_cite = "AVONET")
    extinct = avotrex[avotrex.species.isin(nodes.avotrex_key)][["species", *MEASURES, "skin_imputation_type", "body_imputation_type"]].assign(beak_cite = "AVOTREX")

    # Finally, stack the traits
    traits = pd.concat([extinct, extant], ignore_index = True)

    if len(traits) != 60: # Note the lumped count
        sys.exit(f"ERROR: Expected 60 rows of measurements, got {len(traits)}")

    # We can now merge the traits with the nodes by the lookup key
    nodes = nodes.merge(traits, left_on = "lookup", right_on = "species", how = "left", validate = "many_to_one").drop(columns = ["species", "lookup"])

    # Round to 0.1g — suggested by PoC
    nodes["body_mass"] = nodes.body_mass.round(1)

    if int(nodes[MEASURES].isna().any(axis = 1).sum()) != 0:
        sys.exit("ERROR: Some rows have missing measurements")

    print(f"{len(nodes[nodes.avotrex_status == "EP"])} prehistoric, {len(nodes[nodes.avotrex_key != ''])} extinct")

    return nodes


def add_status_years(nodes):
    """
    Add extinction year and caveat from research CSVs
    """

    years = read_research("status_years.csv", ["key", "extinction_year", "extinction_caveat", "declared_extinct_2023", "source"], nodes)
    need_filled(years, "source")

    bad_rule_values = years.key[~years.declared_extinct_2023.isin(["true", "false"])].tolist()
    if bad_rule_values:
        sys.exit(f"ERROR: declared_extinct_2023 column has invalid values for {bad_rule_values}")

    bad_years = years.key[(years.extinction_year != "") & ~years.extinction_year.str.fullmatch(r"\d{4}")].tolist()
    if bad_years:
        sys.exit(f"ERROR: extinction_year column has invalid values for {bad_years}")

    # Research data checks done, merge nodes with research data; sources not visualized (hand-keyed for now)
    nodes = nodes.merge(years.drop(columns = "source"), on = "key", validate = "one_to_one")

    extinct = set(nodes.key[nodes.display_status == "extinct"])
    with_dates = set(nodes.key[nodes.extinction_year != ""])
    if with_dates != extinct:
        sys.exit(f"ERROR: a year belongs on exactly the extinct species; wrong for {sorted(with_dates ^ extinct)}")

    conflicts = nodes.key[nodes.extinction_caveat.str.contains("year conflict")].tolist()
    if len(conflicts) != EXPECTED["year_conflicts"]:
        sys.exit(f"ERROR: Expected {EXPECTED['year_conflicts']} species with year conflicts, got {len(conflicts)}")

    # Join checks complete, return merged nodes with new columns
    return nodes


def add_islands(nodes):
    """
    Add islands from islands.csv research, with confidence
    """

    islands = read_research("islands.csv", ["key", "island", "island_conf", "range", "source"], nodes)
    need_filled(islands, "source")
    need_filled(islands, "island")

    bad_island_conf = islands.key[~islands.island_conf.isin(["high", "med", "low"])].tolist()
    if bad_island_conf:
        sys.exit(f"ERROR: island_conf column has invalid values for {bad_island_conf}")

    # Checks done, merge
    nodes = nodes.merge(islands.drop(columns = "source"), on = "key", validate = "one_to_one")

    if nodes.island_conf.value_counts().to_dict() != EXPECTED["island_conf"]: # 61 total - 22 extant (no island data)
        sys.exit("ERROR: Island confidence values do not match expected counts")

    # Rule: low confidence islands are stored as unresolved, check if there are any still named
    guessed = nodes.key[(nodes.island_conf == "low") & (nodes.island != "unresolved")].tolist()
    print(f"Low-confidence rows with an island: {guessed}")

    return nodes

def add_tiers(nodes):
    """
    Add tiers of abundance for encoding from tiers.csv; also add peak citation and population estimate
    """

    tiers = read_research("tiers.csv", ["key", "peak_tier", "peak_cite", "population_estimate", "count_year"], nodes)
    need_filled(tiers, "peak_cite")

    bad_tier_values = tiers.key[~tiers.peak_tier.isin(["abundant", "common", "rare", "critical"])].tolist()
    if bad_tier_values:
        sys.exit(f"ERROR: peak_tier column has invalid values for {bad_tier_values}")

    nodes = nodes.merge(tiers, on = "key", validate = "one_to_one")

    if nodes.peak_tier.value_counts().to_dict() != EXPECTED["peak_tier"]:
        sys.exit("ERROR: Peak tier values do not match expected counts")

    return nodes


def add_bills(nodes):
    """
    Adds beak measurements and traits from bill_codes.csv research file
    """

    rubric = pd.read_csv(PATH_RESEARCH + "beak_rubric.csv", encoding = "utf-8-sig")
    codes = read_research("bill_codes.csv", ["key", "beak_kind", "beak_curve_deg", "lower_mand", "beak_shape", "source_1", "source_2"], nodes)
    need_filled(codes, "source_1")

    bands = {}
    for _, row in rubric.iterrows():
        low, high = row.curve_deg_range.split("-")
        bands[row.beak_kind] = (float(low), float(high))

    # Get bill measurements from the codes file and validate them against the rubric
    degrees = pd.to_numeric(codes.beak_curve_deg, errors = "coerce") # Convert to numeric, missing values become NaN
    mandibles = pd.to_numeric(codes.lower_mand, errors = "coerce")

    for i, row in codes.iterrows():
        # Check that all beak kinds are in the rubric
        if row.beak_kind not in bands:
            sys.exit(f"ERROR: {row.key} has beak_kind \"{row.beak_kind}\", which is not in beak_rubric.csv")

        low, high = bands[row.beak_kind]

        # Check that all degrees are within the expected range for the beak kind
        if not low <= degrees[i] <= high:
            sys.exit(f"ERROR: {row.key} is {row.beak_kind} at {row.beak_curve_deg} degrees; the rubric says {low:g}-{high:g}")
        
        if not 0 < mandibles[i] <= 1:
            sys.exit(f"ERROR: lower_mand must be above 0 and at most 1 for {row.key}")

    nodes = nodes.merge(codes.drop(columns = ["source_1", "source_2"]), on = "key", validate = "one_to_one")
    if nodes.beak_kind.value_counts().to_dict() != EXPECTED["beak_kind"]:
        sys.exit("ERROR: Beak kind values do not match expected counts")

    return nodes


def add_dna(nodes):
    """
    Entries with has_dna = "yes" represent a tip in the autosomal tree;
    """

    tips = pd.read_csv(PATH_TIPS, encoding = "utf-8-sig")
    hc_tips = tips[tips.role == "honeycreeper"]
    in_as_tree = set(hc_tips.my_key[hc_tips.tree == "autosomal"])
    in_any_tree = set(hc_tips.my_key)
    stray = sorted(in_any_tree - set(nodes.key))

    if stray:
        sys.exit(f"ERROR: Tips not in nodes.csv: {stray}")

    for key in LOW_QUALITY:
        if key not in in_any_tree:
            sys.exit(f"ERROR: LOW_QUALITY lists {key}, which is not in any tree")

    # Add the has_dna column based on presence in the AS tree, low quality tips, or absence from both
    def dna(key):
        if key in LOW_QUALITY:
            return "low"
        elif key in in_as_tree:
            return "yes"
        else:
            return "no"

    # This is our "merge" in this function—only adding one column
    nodes["has_dna"] = nodes.key.map(dna)
    if nodes.has_dna.value_counts().to_dict() != EXPECTED["has_dna"]:
        sys.exit("ERROR: DNA presence values do not match expected counts")

    return nodes


###########################################################################
"""
ASSEMBLY STEP: Run all functions in order to build the final nodes.csv file
- skips steps whose required research file is missing!
"""
###########################################################################


STEPS = [
    (add_names,        PATH_RESEARCH + "names.csv"),
    (add_measurements, None),
    (add_status_years, PATH_RESEARCH + "status_years.csv"),
    (add_islands,      PATH_RESEARCH + "islands.csv"),
    (add_tiers,        PATH_RESEARCH + "tiers.csv"),
    (add_bills,        PATH_RESEARCH + "bill_codes.csv"),
    (add_dna,          PATH_TIPS)
]


def assemble(nodes):
    """
    Leaves blank columns for skipped steps, writes the data
    """

    for col in COLUMNS:
        if col not in nodes.columns:
            nodes[col] = ""

    nodes[COLUMNS].to_csv(PATH_OUTPUT, index = False, encoding = "utf-8", float_format = "%g")
    print(f"Saved {len(nodes)} rows to {PATH_OUTPUT}")

    left_empty = [col for col in COLUMNS if (nodes[col].fillna("") == "").all()]
    if left_empty:
        print(f"WARNING: The following columns are left empty: {', '.join(left_empty)}")


def main():
    nodes = start_nodes()
    for step, needs in STEPS:
        if needs and not os.path.exists(needs):
            print(f"Skipping {step.__name__} because {needs} does not exist")
            continue
        nodes = step(nodes)
    assemble(nodes)

if __name__ == "__main__":
    main()
