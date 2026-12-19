"""What people call a company: "Google", not "Alphabet Inc. Class A Common Stock".

`COMMON_NAMES` covers widely held stocks and funds, so those need no lookup.
Anything else is its registered name with the share class and the legal
wording (Inc, Corp, Holdings) taken off.
"""
import re
from typing import Optional

COMMON_NAMES = {
    # Technology
    "AAPL": "Apple", "MSFT": "Microsoft", "GOOGL": "Google", "GOOG": "Google", "AMZN": "Amazon",
    "META": "Meta", "NVDA": "Nvidia", "TSLA": "Tesla", "AVGO": "Broadcom", "TSM": "TSMC", "AMD": "AMD",
    "INTC": "Intel", "QCOM": "Qualcomm", "TXN": "Texas Instruments", "MU": "Micron", "ARM": "Arm",
    "ASML": "ASML", "AMAT": "Applied Materials", "LRCX": "Lam Research", "KLAC": "KLA", "MRVL": "Marvell",
    "ADI": "Analog Devices", "SMCI": "Supermicro", "DELL": "Dell", "HPQ": "HP", "HPE": "Hewlett Packard Enterprise",
    "IBM": "IBM", "ORCL": "Oracle", "CRM": "Salesforce", "ADBE": "Adobe", "NOW": "ServiceNow", "INTU": "Intuit",
    "CSCO": "Cisco", "ACN": "Accenture", "PLTR": "Palantir", "SNOW": "Snowflake", "DDOG": "Datadog",
    "NET": "Cloudflare", "CRWD": "CrowdStrike", "PANW": "Palo Alto Networks", "ZS": "Zscaler", "FTNT": "Fortinet",
    "OKTA": "Okta", "MDB": "MongoDB", "TEAM": "Atlassian", "WDAY": "Workday", "TWLO": "Twilio", "ZM": "Zoom",
    "DOCU": "DocuSign", "U": "Unity", "PATH": "UiPath", "AI": "C3 AI", "SOUN": "SoundHound", "IONQ": "IonQ",
    "RGTI": "Rigetti", "APP": "AppLovin", "WDC": "Western Digital", "STX": "Seagate", "SNDK": "SanDisk",
    "GLW": "Corning", "ANET": "Arista", "VRT": "Vertiv", "CRWV": "CoreWeave", "NBIS": "Nebius", "BB": "BlackBerry",
    "NOK": "Nokia", "SONY": "Sony", "SAP": "SAP", "SHOP": "Shopify", "ADP": "ADP",
    # Internet, media, telecom
    "NFLX": "Netflix", "DIS": "Disney", "SPOT": "Spotify", "ROKU": "Roku", "SNAP": "Snapchat", "PINS": "Pinterest",
    "RDDT": "Reddit", "MTCH": "Match", "TTD": "The Trade Desk", "UBER": "Uber", "LYFT": "Lyft", "ABNB": "Airbnb",
    "BKNG": "Booking.com", "EXPE": "Expedia", "DASH": "DoorDash", "EBAY": "eBay", "ETSY": "Etsy", "W": "Wayfair",
    "CHWY": "Chewy", "CVNA": "Carvana", "BABA": "Alibaba", "JD": "JD.com", "PDD": "Temu", "BIDU": "Baidu",
    "SE": "Sea", "MELI": "Mercado Libre", "EA": "Electronic Arts", "TTWO": "Take-Two", "RBLX": "Roblox",
    "NTDOY": "Nintendo", "T": "AT&T", "VZ": "Verizon", "TMUS": "T-Mobile", "CMCSA": "Comcast", "CHTR": "Charter",
    "WBD": "Warner Bros. Discovery", "FOXA": "Fox", "FOX": "Fox", "LYV": "Live Nation", "SIRI": "SiriusXM",
    "DJT": "Trump Media",
    # Money
    "BRK.A": "Berkshire Hathaway", "BRK.B": "Berkshire Hathaway", "JPM": "JPMorgan", "BAC": "Bank of America",
    "WFC": "Wells Fargo", "C": "Citi", "GS": "Goldman Sachs", "MS": "Morgan Stanley", "USB": "U.S. Bank",
    "PNC": "PNC", "TFC": "Truist", "COF": "Capital One", "SCHW": "Charles Schwab", "BLK": "BlackRock",
    "BX": "Blackstone", "KKR": "KKR", "V": "Visa", "MA": "Mastercard", "AXP": "American Express",
    "PYPL": "PayPal", "XYZ": "Block", "SQ": "Block", "SOFI": "SoFi", "HOOD": "Robinhood", "COIN": "Coinbase",
    "AFRM": "Affirm", "UPST": "Upstart", "NU": "Nubank", "IBKR": "Interactive Brokers", "CME": "CME",
    "ICE": "ICE", "SPGI": "S&P Global", "MCO": "Moody's", "PGR": "Progressive", "ALL": "Allstate",
    "TRV": "Travelers", "MET": "MetLife", "AIG": "AIG", "CB": "Chubb", "LMND": "Lemonade", "FNMA": "Fannie Mae",
    "FMCC": "Freddie Mac", "RKT": "Rocket Mortgage", "CRCL": "Circle",
    # Bitcoin companies
    "MSTR": "MicroStrategy", "MARA": "MARA", "RIOT": "Riot", "CLSK": "CleanSpark", "IREN": "IREN", "HUT": "Hut 8",
    "XXI": "Twenty One", "GLXY": "Galaxy Digital", "BMNR": "BitMine",
    # Shops, food, consumer
    "WMT": "Walmart", "COST": "Costco", "TGT": "Target", "HD": "Home Depot", "LOW": "Lowe's", "BBY": "Best Buy",
    "KR": "Kroger", "DG": "Dollar General", "DLTR": "Dollar Tree", "TJX": "TJ Maxx", "ROST": "Ross", "M": "Macy's",
    "KSS": "Kohl's", "GAP": "Gap", "ULTA": "Ulta", "GME": "GameStop", "AMC": "AMC", "NKE": "Nike",
    "LULU": "Lululemon", "ONON": "On", "DECK": "Deckers", "CROX": "Crocs", "UAA": "Under Armour", "UA": "Under Armour",
    "SBUX": "Starbucks", "MCD": "McDonald's", "CMG": "Chipotle", "YUM": "Yum! Brands", "DPZ": "Domino's",
    "WEN": "Wendy's", "QSR": "Burger King", "CAVA": "Cava", "SG": "Sweetgreen", "BROS": "Dutch Bros",
    "SHAK": "Shake Shack", "DRI": "Darden", "TXRH": "Texas Roadhouse", "KO": "Coca-Cola", "PEP": "Pepsi",
    "MNST": "Monster", "CELH": "Celsius", "KDP": "Keurig Dr Pepper", "PG": "Procter & Gamble", "CL": "Colgate",
    "KMB": "Kimberly-Clark", "EL": "Estée Lauder", "KHC": "Kraft Heinz", "GIS": "General Mills", "HSY": "Hershey",
    "MDLZ": "Mondelez", "K": "Kellogg", "CPB": "Campbell's", "TSN": "Tyson", "BYND": "Beyond Meat", "CAG": "Conagra",
    "PM": "Philip Morris", "MO": "Altria", "BUD": "Budweiser", "STZ": "Constellation Brands", "DEO": "Diageo",
    "PTON": "Peloton", "MAT": "Mattel", "HAS": "Hasbro", "WHR": "Whirlpool", "HLT": "Hilton", "MAR": "Marriott",
    "H": "Hyatt", "RCL": "Royal Caribbean", "CCL": "Carnival", "NCLH": "Norwegian Cruise Line", "DKNG": "DraftKings",
    "MGM": "MGM Resorts", "LVS": "Las Vegas Sands", "WYNN": "Wynn",
    # Health
    "LLY": "Eli Lilly", "JNJ": "Johnson & Johnson", "PFE": "Pfizer", "MRK": "Merck", "ABBV": "AbbVie",
    "ABT": "Abbott", "BMY": "Bristol Myers Squibb", "AMGN": "Amgen", "GILD": "Gilead", "MRNA": "Moderna",
    "BNTX": "BioNTech", "NVO": "Novo Nordisk", "AZN": "AstraZeneca", "REGN": "Regeneron", "VRTX": "Vertex",
    "BIIB": "Biogen", "UNH": "UnitedHealth", "CVS": "CVS", "CI": "Cigna", "ELV": "Elevance", "HUM": "Humana",
    "HCA": "HCA", "TMO": "Thermo Fisher", "DHR": "Danaher", "ISRG": "Intuitive Surgical", "MDT": "Medtronic",
    "SYK": "Stryker", "BSX": "Boston Scientific", "DXCM": "Dexcom", "HIMS": "Hims & Hers", "TEM": "Tempus AI",
    "OSCR": "Oscar Health", "TDOC": "Teladoc", "ZTS": "Zoetis", "CRSP": "CRISPR",
    # Industry, energy, travel
    "XOM": "Exxon", "CVX": "Chevron", "COP": "ConocoPhillips", "OXY": "Occidental", "SHEL": "Shell", "BP": "BP",
    "SLB": "Schlumberger", "HAL": "Halliburton", "KMI": "Kinder Morgan", "ET": "Energy Transfer",
    "EPD": "Enterprise Products", "NEE": "NextEra", "DUK": "Duke Energy", "SO": "Southern Company",
    "CEG": "Constellation Energy", "VST": "Vistra", "OKLO": "Oklo", "SMR": "NuScale", "CCJ": "Cameco",
    "ENPH": "Enphase", "FSLR": "First Solar", "PLUG": "Plug Power", "BE": "Bloom Energy", "GE": "GE Aerospace",
    "GEV": "GE Vernova", "BA": "Boeing", "LMT": "Lockheed Martin", "RTX": "Raytheon", "NOC": "Northrop Grumman",
    "GD": "General Dynamics", "HON": "Honeywell", "CAT": "Caterpillar", "DE": "John Deere", "MMM": "3M",
    "EMR": "Emerson", "ETN": "Eaton", "UPS": "UPS", "FDX": "FedEx", "UNP": "Union Pacific", "WM": "Waste Management",
    "DAL": "Delta", "UAL": "United Airlines", "AAL": "American Airlines", "LUV": "Southwest", "JBLU": "JetBlue",
    "F": "Ford", "GM": "GM", "TM": "Toyota", "HMC": "Honda", "RACE": "Ferrari", "STLA": "Stellantis",
    "RIVN": "Rivian", "LCID": "Lucid", "NIO": "NIO", "JOBY": "Joby", "ACHR": "Archer", "RKLB": "Rocket Lab",
    "ASTS": "AST SpaceMobile", "LUNR": "Intuitive Machines", "SPCE": "Virgin Galactic", "NUE": "Nucor",
    "FCX": "Freeport-McMoRan", "NEM": "Newmont", "SHW": "Sherwin-Williams", "LIN": "Linde", "MP": "MP Materials",
    # Property
    "O": "Realty Income", "AMT": "American Tower", "PLD": "Prologis", "SPG": "Simon Property", "EQIX": "Equinix",
    "DLR": "Digital Realty", "PSA": "Public Storage", "VICI": "VICI Properties", "Z": "Zillow", "ZG": "Zillow",
    "OPEN": "Opendoor", "RDFN": "Redfin",
    # Funds
    "VOO": "Vanguard S&P 500", "VTI": "Vanguard Total Market", "VT": "Vanguard Total World",
    "VXUS": "Vanguard International", "VEA": "Vanguard Developed Markets", "VWO": "Vanguard Emerging Markets",
    "VUG": "Vanguard Growth", "VTV": "Vanguard Value", "VIG": "Vanguard Dividend Growth",
    "VYM": "Vanguard High Dividend", "VGT": "Vanguard Tech", "VNQ": "Vanguard Real Estate", "VB": "Vanguard Small Cap",
    "VO": "Vanguard Mid Cap", "BND": "Vanguard Total Bond", "BNDX": "Vanguard International Bond",
    "SPY": "SPDR S&P 500", "SPYM": "SPDR S&P 500", "SPLG": "SPDR S&P 500", "IVV": "iShares S&P 500",
    "QQQ": "Invesco QQQ", "QQQM": "Invesco QQQ", "TQQQ": "3x Nasdaq 100", "SQQQ": "3x Inverse Nasdaq 100",
    "DIA": "SPDR Dow Jones", "IWM": "iShares Russell 2000", "RSP": "S&P 500 Equal Weight", "SCHD": "Schwab Dividend",
    "SCHB": "Schwab Total Market", "SCHX": "Schwab Large Cap", "SCHG": "Schwab Growth", "SCHF": "Schwab International",
    "JEPI": "JPMorgan Premium Income", "JEPQ": "JPMorgan Nasdaq Premium Income", "AGG": "iShares Total Bond",
    "TLT": "iShares 20+ Year Treasury", "SGOV": "iShares 0-3 Month Treasury", "BIL": "SPDR 1-3 Month Treasury",
    "ITOT": "iShares Total Market", "IEFA": "iShares Developed Markets", "IEMG": "iShares Emerging Markets",
    "SOXX": "iShares Semiconductors", "SMH": "VanEck Semiconductors", "SOXL": "3x Semiconductors",
    "XLK": "SPDR Tech", "XLF": "SPDR Financials", "XLE": "SPDR Energy", "XLV": "SPDR Health Care",
    "ARKK": "ARK Innovation", "GLD": "SPDR Gold", "IAU": "iShares Gold", "SLV": "iShares Silver",
    "IBIT": "iShares Bitcoin", "FBTC": "Fidelity Bitcoin", "GBTC": "Grayscale Bitcoin", "BITB": "Bitwise Bitcoin",
    "ARKB": "ARK Bitcoin", "BITO": "ProShares Bitcoin", "ETHA": "iShares Ethereum", "ETHE": "Grayscale Ethereum",
}

# Where the description of the security starts, after the company's name.
_SECURITY = re.compile(
    r"[\s,(\-–]+(?:(?:class|series)\s+[a-z0-9]\b|common\s+(?:stock|shares?)\b|ordinary\s+shares?\b|capital\s+stock\b"
    r"|(?:sponsored\s+)?(?:american\s+)?depositary\b|subordinate\s+voting\b|(?:sponsored\s+)?(?:adr|ads)\b|new\s+york\s+registry\b).*$",
    re.IGNORECASE,
)
_LEGAL = re.compile(
    r"(?:\s*,\s*|\s+)(?:&\s*|and\s+)?(?:inc|incorporated|corp|corporation|co|company|ltd|limited|llc|l\.l\.c|lp|l\.p|plc|p\.l\.c"
    r"|n\.?v|s\.?a|s\.?e|a\.?g|a/s|asa|holdings?|group|etf|trust)\.?$",
    re.IGNORECASE,
)


def clean_name(name: str) -> str:
    """A registered name without its share class or legal wording."""
    text = " ".join(name.split())
    short = _SECURITY.sub("", text)
    short = re.sub(r"\s*(?:\([^)]*\)|/[A-Za-z]{2,3}/?)$", "", short)
    while (cut := _LEGAL.sub("", short).rstrip(" ,&-")) != short:
        short = cut
    short = re.sub(r"^the\s+(?=\S)", "", short, flags=re.IGNORECASE)
    if short.isupper():
        # "ROCKET LAB" was shouted; "KLA" and "ASML" are just names like that.
        short = " ".join(w.capitalize() if len(w) > 3 and w.isalpha() and " " in short else w for w in short.split())
    return short or text


def common_name(ticker: str, name: Optional[str] = None) -> Optional[str]:
    """The everyday name for a security, or None when nothing is known."""
    known = COMMON_NAMES.get(ticker.upper())
    if known:
        return known
    if not name or name.upper() == ticker.upper():
        return None
    return clean_name(name)
