"""Run only against TAB's dedicated, loopback-only design review database."""
import hashlib
import io
import json
import os
import random
import secrets
import sqlite3
import time
import uuid
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

directory = Path(os.environ["LOCALAPPDATA"]) / "TAB-Bill-Desk" / "design-review"
directory.mkdir(parents=True, exist_ok=True)
db = sqlite3.connect(directory / "bots.sqlite", timeout=15)
db.execute("PRAGMA journal_mode=WAL")
db.execute("CREATE TABLE IF NOT EXISTS objects(path TEXT PRIMARY KEY, body BLOB, version TEXT)")
names = "mira_lane theo_cedar bluefin jo_field calico_fern riverkit moss_lark aria_rows west_loop ashmap june_oak sol_pocket remy_lane luca_dawn olive_press juno_east wren_studio mint_fox casper_ash fernhill".split()
catalog = [
 ("Utilities","Keeping the lights on",184.76,"My electric bill ran high after a cold month. I have covered rent and am chipping away at the remaining balance."),
 ("Car","Brake pads before my next shift",436.80,"My commute starts before the first bus. The shop quoted me for new front pads and rotors."),
 ("Housing","Closing my rent gap",725,"Moving between two jobs left a gap in this month's rent. My next paycheck covers the rest."),
 ("Debt","Last installment on a laptop repair",132.50,"The replacement screen got me back to freelance work. This is the final installment on the repair."),
 ("Utilities","A water bill after a leak",247.18,"The pipe under my sink is fixed. The higher water charge landed a month later."),
 ("Crypto loss","Replacing part of my trading loss",320,"I closed a losing trade and paused trading. This is the portion I am asking for help with."),
 ("Housing","A deposit for my new room",540,"I found a room closer to work. I have the first month's rent and am saving for the deposit."),
 ("Car","Two tires for the family car",298.64,"Both front tires need replacing. I use the car for school runs and weekend shifts."),
 ("Utilities","Internet for the next billing cycle",68.99,"I tutor online from home. A little help keeps my connection up for another month."),
 ("Debt","My last dental installment",210,"I split a dental repair into three payments. I have made the first two."),
 ("Housing","Storage while I move",95,"My leases overlap by a week. A small storage unit lets me move my furniture in one trip."),
 ("Car","A replacement starter motor",384.25,"The mechanic traced the fault to the starter. The quote includes the part and installation."),
]

def get(path):
    row = db.execute("SELECT body FROM objects WHERE path=?", (path,)).fetchone()
    return json.loads(row[0]) if row else None

def put(path, data):
    payload = data if isinstance(data, bytes) else json.dumps(data).encode()
    db.execute("INSERT OR REPLACE INTO objects VALUES (?,?,?)", (path, payload, uuid.uuid4().hex))

def identifier(key):
    return str(uuid.uuid5(uuid.NAMESPACE_URL, "localhost/tab/design-review/" + key))

def sheet(index, page, title, amount, category):
    palette = [(224,235,223),(235,226,210),(220,230,239),(235,223,228)]
    image = Image.new("RGB",(880,500),palette[index % len(palette)])
    pen = ImageDraw.Draw(image)
    def font(size):
        return ImageFont.truetype("C:/Windows/Fonts/consola.ttf",size)
    pen.rounded_rectangle((40,30,840,470),radius=8,fill="#faf9f2")
    pen.text((75,69), category.upper()+"  /  "+("COST SUMMARY" if page==0 else "PAYMENT WORKSHEET"),font=font(23),fill="#426452")
    pen.line((75,122,805,122),fill="#969d96",width=2)
    pen.text((75,170),title,font=font(30),fill="#26342d")
    pen.text((75,265),"Amount requested" if page==0 else "Funding target",font=font(21),fill="#56635b")
    pen.text((75,300),f"USD {amount:,.2f}",font=font(46),fill="#202b26")
    pen.text((75,412),f"Personal budget notes     |     Sheet {page+1:02d}",font=font(19),fill="#5d695f")
    buf=io.BytesIO();image.save(buf,"PNG");return buf.getvalue()

def pay(bill, donor, cents, when):
    path="funding/"+bill["id"]
    ledger=get(path) or {"items":[]}
    remaining=round(bill["amount"]*100)-sum(row["cents"] for row in ledger["items"])
    cents=min(cents,remaining)
    if cents<1 or donor==bill["alias"]:return
    ledger["items"].append(dict(reference=str(uuid.uuid4()),billId=bill["id"],title=bill["title"],alias=bill["alias"],donor=donor,cents=cents,time=when,state="settled"))
    put(path,ledger)

def seed():
    now=int(time.time()*1000)
    with db:
        if get("studio/initialized"):return
        for name in names:
            salt=secrets.token_hex(16)
            password="LocalTabReview24" if name==names[0] else secrets.token_urlsafe(32)
            digest=hashlib.scrypt(password.encode(),salt=salt.encode(),n=16384,r=8,p=1,dklen=64)
            put("accounts/"+name,dict(salt=salt,hash=digest.hex()))
        for i,(category,title,amount,story) in enumerate(catalog):
            alias=names[i];key=identifier(alias);files=[]
            for page in range(2 if i%3==0 else 1):
                data=sheet(i,page,title,amount,category);fid=identifier(alias+str(page))
                put(f"files/{alias}/{fid}/0",data)
                files.append(dict(id=fid,name=["cost-summary.png","worksheet.png"][page],type="image/png",bytes=len(data)))
            posted=now-(i+2)*3600000
            bill=dict(id=key,title=title,amount=amount,category=category,story=story,alias=alias,time=posted,files=files,recipient=None)
            put("bills/"+key,bill)
            target=round(amount*100*[0.25,0.54,0.12,1,0.76,0,0.41,0.88,1,0.33,0,0.19][i])
            for j in range(3):
                pay(bill,names[(i+j+1)%len(names)],target//3+(target%3 if j==2 else 0),posted+(j+1)*60000)
        put("studio/initialized",{"schema":1})

def tick():
    with db:
        db.execute("BEGIN IMMEDIATE")
        choices=[]
        for name in names[:len(catalog)]:
            b=get("bills/"+identifier(name)); ledger=get("funding/"+b["id"]) or {"items":[]}
            if sum(p["cents"] for p in ledger["items"])<round(b["amount"]*100):choices.append(b)
        if choices:
            b=random.choice(choices)
            pay(b,random.choice([n for n in names if n!=b["alias"]]),random.choice([125,250,500,750]),int(time.time()*1000))

if __name__=="__main__":
    seed()
    while True:
        time.sleep(random.randint(65,120))
        tick()
