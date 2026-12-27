#!/usr/bin/env python3
"""Generate SaveGara vendor contract PDFs from VENDOR_AGREEMENT.md.

Outputs (next to this script):
  VENDOR_CONTRACT_ONE_PAGE.pdf                 - 1 page only, printable/signable
  VENDOR_CONTRACT_SUMMARY_AND_FULL.pdf         - page 1 summary + full agreement
Requires: reportlab  (pip install reportlab)
"""
import re, os, html
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.colors import HexColor, white
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_LEFT
from reportlab.platypus import (SimpleDocTemplate, Paragraph, Spacer, Table,
                                TableStyle, PageBreak, KeepTogether, HRFlowable)
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
NAVY = HexColor("#12355B"); GREEN = HexColor("#0E7C4A"); GREEN_L = HexColor("#E7F4ED")
ORANGE = HexColor("#E8890C"); GREY = HexColor("#5B6B7B"); BG = HexColor("#F4F7F9")
LINE = HexColor("#D6DEE6"); AMBER_L = HexColor("#FFF4E0")

for name, path in [("LS", "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"),
                   ("LSB", "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"),
                   ("LSI", "/usr/share/fonts/truetype/liberation/LiberationSans-Italic.ttf")]:
    if os.path.exists(path):
        pdfmetrics.registerFont(TTFont(name, path))
if "LS" in pdfmetrics.getRegisteredFontNames():
    pdfmetrics.registerFontFamily("LS", normal="LS", bold="LSB", italic="LSI", boldItalic="LSB")
F, FB, FI = ("LS", "LSB", "LSI") if "LS" in pdfmetrics.getRegisteredFontNames() else ("Helvetica", "Helvetica-Bold", "Helvetica-Oblique")

def S(name, **kw):
    base = dict(fontName=F, textColor=NAVY, leading=10, fontSize=8, alignment=TA_LEFT, spaceAfter=0)
    base.update(kw); return ParagraphStyle(name, **base)

title = S("t", fontName=FB, fontSize=19, leading=22)
sub   = S("sub", fontSize=8.6, leading=11, textColor=GREY)
h2    = S("h2", fontName=FB, fontSize=10.2, leading=12, textColor=GREEN, spaceBefore=7, spaceAfter=3)
body  = S("b", fontSize=9.1, leading=12.4, leftIndent=9, firstLineIndent=-9, spaceAfter=2.5)
small = S("sm", fontSize=7.8, leading=10.2, textColor=GREY)
cell  = S("c", fontSize=8.6, leading=11.2)
cellb = S("cb", fontName=FB, fontSize=8.6, leading=11.2)
promise_t = S("pt", fontName=FB, fontSize=9.4, leading=11, textColor=GREEN)
promise_b = S("pb", fontSize=8, leading=10, textColor=NAVY)

def P(text, style=body): return Paragraph(text, style)
def bullets(items, style=body):
    return [P(f'<font color="#0E7C4A">•</font>&nbsp;&nbsp;{i}', style) for i in items]

def header_footer(canvas, doc):
    canvas.saveState()
    w, h = A4
    canvas.setFillColor(GREEN); canvas.rect(0, h - 7*mm, w, 7*mm, stroke=0, fill=1)
    canvas.setFillColor(white); canvas.setFont(FB, 10)
    canvas.drawString(14*mm, h - 4.9*mm, "SaveGara")
    canvas.setFont(F, 7.5); canvas.drawString(38*mm, h - 4.9*mm, "Nepal deals, honestly priced  •  savegara.com")
    canvas.setFont(FB, 7.5); canvas.drawRightString(w - 14*mm, h - 4.9*mm, "DRAFT — lawyer review pending")
    canvas.setFillColor(GREY); canvas.setFont(F, 6.8)
    canvas.drawString(14*mm, 10*mm, "SaveGara Vendor Agreement v2.0-draft · 27 Dec 2026 · Draft for Nepal lawyer review — not legal advice.")
    canvas.drawRightString(w - 14*mm, 10*mm, f"Page {doc.page}")
    canvas.restoreState()

def summary_story():
    st = []
    st.append(P("Vendor Agreement — One-Page Summary", title))
    st.append(P("Growth first: more vendors, more customers. No pressure. &nbsp;|&nbsp; "
                "[SAVEGARA LEGAL NAME] · Reg. [____] · PAN/VAT [____] · [REGISTERED ADDRESS]", sub))
    st.append(Spacer(1, 4*mm))

    promises = [
        ("No fees", "No joining, listing or monthly fee."),
        ("No binding period", "Join today. Leave any time, free."),
        ("No exclusivity", "Sell on Facebook, Daraz, your shop — anywhere."),
        ("No commission chase", "Pay-at-venue: zero commission, no invoice."),
    ]
    row = [[P(f"{t}", promise_t), P(b, promise_b)] for t, b in promises]
    # 4 boxes in one table, each cell stacked
    cells = []
    for t, b in promises:
        inner = Table([[P(t, promise_t)], [P(b, promise_b)]], colWidths=[40*mm])
        inner.setStyle(TableStyle([("LEFTPADDING",(0,0),(-1,-1),4),("RIGHTPADDING",(0,0),(-1,-1),4),
                                   ("TOPPADDING",(0,0),(-1,-1),1),("BOTTOMPADDING",(0,0),(-1,-1),1)]))
        cells.append(inner)
    t = Table([cells], colWidths=[45.5*mm]*4)
    t.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,-1),GREEN_L),("BOX",(0,0),(-1,-1),0.7,GREEN),
                           ("INNERGRID",(0,0),(-1,-1),0.4,LINE),("VALIGN",(0,0),(-1,-1),"TOP"),
                           ("LEFTPADDING",(0,0),(-1,-1),2),("RIGHTPADDING",(0,0),(-1,-1),2),
                           ("TOPPADDING",(0,0),(-1,-1),4),("BOTTOMPADDING",(0,0),(-1,-1),4)]))
    st.append(t); st.append(Spacer(1, 2.5*mm))

    left = [P("SaveGara promises", h2)] + bullets([
        "List your deals and pass claims to you in real time; enforce the quantity / slot capacity <b>you</b> set.",
        "Commission <b>only</b> from token/prepay money through SaveGara, at the rate shown <b>before</b> you publish; balance released on redemption.",
        "Pay out released money on the published cycle; show the full split in the Vendor Portal.",
        "Handle complaints/grievances within Nepal e-commerce law timelines; disclose any paid promotion.",
        "Give 14 days' notice of material changes. No binding period or exclusivity will be imposed without your express acceptance.",
        "Suspend only for real reasons (fraud, fake deals, dishonoured claims, illegal/unsafe listings, data misuse) — with reason and a chance to fix, except immediate customer risk.",
    ])
    right = [P("Vendor promises — only three real duties", h2)] + bullets([
        "<b>List truthfully:</b> genuine normal price, final price incl. applicable tax, extra charges, quantity, slots, expiry, branch. No fake discounts, photos or reviews.",
        "<b>Honour every accepted claim</b> at the published terms; no extra compulsory charges, no lesser substitute without customer agreement.",
        "<b>Treat customers fairly:</b> bill/receipt for payments, lawful refunds, reply to claim messages within 2 working days.",
        "Keep listings current; pause/edit promptly if sold out or closed. Accepted claims stay honoured (or refunded).",
        "Use customer name/mobile <b>only</b> to fulfil that claim — no marketing lists, no sharing/selling data.",
        "Hold valid registration / sector licences (health, dental, education, food, travel) for what you list.",
    ])
    cols = Table([[left, right]], colWidths=[91*mm, 91*mm])
    cols.setStyle(TableStyle([("VALIGN",(0,0),(-1,-1),"TOP"),("LEFTPADDING",(0,0),(0,0),0),
                              ("LEFTPADDING",(1,0),(1,0),6),("RIGHTPADDING",(-1,0),(-1,0),0),
                              ("LINEBEFORE",(1,0),(1,0),0.4,LINE),
                              ("TOPPADDING",(0,0),(-1,-1),0),("BOTTOMPADDING",(0,0),(-1,-1),0)]))
    st.append(cols)

    st.append(P("Money — nobody chases anybody", h2))
    money = Table([
        [P("<b>Pay at venue</b>", cellb), P("Customer pays you directly. SaveGara charges <b>no commission</b> and sends no invoice.", cell)],
        [P("<b>Token / prepay</b>", cellb), P("Customer pays SaveGara first. Shown commission deducted, balance held and <b>released to you on redemption</b>. "
                                             "If you dishonour a valid claim, customer is refunded (Purchase Guarantee) from held money.", cell)],
    ], colWidths=[32*mm, 150*mm])
    money.setStyle(TableStyle([("BACKGROUND",(0,0),(0,-1),BG),("BOX",(0,0),(-1,-1),0.5,LINE),
                               ("INNERGRID",(0,0),(-1,-1),0.4,LINE),("VALIGN",(0,0),(-1,-1),"TOP"),
                               ("LEFTPADDING",(0,0),(-1,-1),5),("RIGHTPADDING",(0,0),(-1,-1),5),
                               ("TOPPADDING",(0,0),(-1,-1),3),("BOTTOMPADDING",(0,0),(-1,-1),3)]))
    st.append(money)

    st.append(P("Saral bhasama (Roman Nepali)", h2))
    nep = ("<b>Kunai fee chhaina</b> — join, listing, mahina-mahina kei tirnu pardaina. &nbsp;"
           "<b>Bandhan chhaina</b> — jati bela pani chhodna sakinchha, penalty chhaina; aru thau ma pani bechna painchha. &nbsp;"
           "<b>Commission chase gardainau</b> — pasal ma tirne deal ma commission chhaina; token/prepay SaveGara bata aayo bhane matra, "
           "pahile dekhaieko rate katiera redeem bhayepachhi paisa release huncha. &nbsp;"
           "<b>Tapai ko kaam:</b> sahi price/jankari halne, fake discount nahalne, claim gareko customer lai deal dine, bill dine. &nbsp;"
           "Customer ko data booking pura garna matra. Chhodda pahile claim bhaisakeko deal pura garnu parchha.")
    nt = Table([[P(nep, S("nep", fontSize=8.5, leading=11.4))]], colWidths=[182*mm])
    nt.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,-1),AMBER_L),("BOX",(0,0),(-1,-1),0.5,ORANGE),
                            ("LEFTPADDING",(0,0),(-1,-1),6),("RIGHTPADDING",(0,0),(-1,-1),6),
                            ("TOPPADDING",(0,0),(-1,-1),4),("BOTTOMPADDING",(0,0),(-1,-1),4)]))
    st.append(nt)
    st.append(Spacer(1, 2*mm))
    st.append(P("This page summarises the full SaveGara Vendor Agreement v2.0-draft (in the Vendor Portal and attached to the combined PDF). "
                "If this summary and the full agreement differ, the full agreement controls. Governed by Nepal law "
                "(E-Commerce Act 2081, Consumer Protection Act 2075, Electronic Transactions Act 2063, Individual Privacy Act 2075). "
                "Electronic acceptance in the portal or signing below both count. <b>Draft — complete legal name/PAN/address and Nepal lawyer review before launch use.</b>", small))
    st.append(Spacer(1, 3*mm))

    def field(label, w=86*mm):
        inner = Table([[P(label, small)], [P("&nbsp;", body)]], colWidths=[w])
        inner.setStyle(TableStyle([("LINEBELOW",(0,1),(0,1),0.6,GREY),
                                   ("LEFTPADDING",(0,0),(-1,-1),0),("TOPPADDING",(0,0),(-1,-1),1),
                                   ("BOTTOMPADDING",(0,0),(-1,-1),2)]))
        return inner
    sig = Table([
        [field("Business name"), field("PAN / Registration no.")],
        [field("Business address / branch"), field("Mobile / WhatsApp · Email")],
        [field("Authorised signer — name &amp; title"), field("Signature &amp; date")],
        [field("For SaveGara — name &amp; title"), field("Signature &amp; date · Support: [SUPPORT EMAIL / PHONE]")],
    ], colWidths=[91*mm, 91*mm], rowHeights=[16*mm]*4)
    sig.setStyle(TableStyle([("VALIGN",(0,0),(-1,-1),"TOP"),("LEFTPADDING",(0,0),(0,-1),0),
                             ("LEFTPADDING",(1,0),(1,-1),8),("RIGHTPADDING",(-1,0),(-1,-1),0),
                             ("TOPPADDING",(0,0),(-1,-1),1),("BOTTOMPADDING",(0,0),(-1,-1),1)]))
    st.append(P("Sign / accept", h2)); st.append(sig)
    return st

def md_to_story(path):
    h1 = S("h1", fontName=FB, fontSize=15, leading=18, spaceAfter=4)
    hh = S("hh", fontName=FB, fontSize=11, leading=13, textColor=GREEN, spaceBefore=9, spaceAfter=3)
    bb = S("bb", fontSize=9, leading=12.5, spaceAfter=4)
    bl = S("bl", fontSize=9, leading=12.5, leftIndent=10, spaceAfter=2)
    def fmt(t):
        t = html.escape(t)
        t = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", t)
        t = re.sub(r"(?<!\*)\*([^*]+)\*(?!\*)", r"<i>\1</i>", t)
        return t
    st, para, bullet = [], [], []
    def flush():
        if para: st.append(P(fmt(" ".join(para)), bb)); para.clear()
        if bullet: st.append(P("•&nbsp;&nbsp;" + fmt(" ".join(bullet)), bl)); bullet.clear()
    for raw in open(path, encoding="utf-8"):
        line = raw.rstrip()
        if line.startswith("# "): flush(); st.append(P(fmt(line[2:]), h1))
        elif line.startswith("## "): flush(); st.append(P(fmt(line[3:]), hh))
        elif line.startswith("---"): flush(); st.append(HRFlowable(width="100%", color=LINE, spaceAfter=4, spaceBefore=4))
        elif line.strip().startswith("- "):
            if bullet: flush()
            para.clear(); bullet.append(line.strip()[2:])
        elif not line.strip(): flush()
        elif line.startswith("  ") and bullet: bullet.append(line.strip())
        else:
            if bullet: flush()
            para.append(line.strip())
    flush()
    st.append(Spacer(1, 6*mm))
    st.append(P("Acceptance (full agreement)", hh))
    st.append(P("Accepted by: ______________________ &nbsp; Business: ______________________ &nbsp; "
                "PAN/Registration: ______________ &nbsp; Date: ______________ &nbsp; Version: 2.0-draft<br/>"
                "For SaveGara: ______________________ &nbsp; Signature: ______________________ &nbsp; Date: ______________", bb))
    return st

def build(filename, story):
    doc = SimpleDocTemplate(os.path.join(HERE, filename), pagesize=A4,
                            leftMargin=14*mm, rightMargin=14*mm, topMargin=11*mm, bottomMargin=13*mm,
                            title="SaveGara Vendor Agreement", author="SaveGara")
    doc.build(story, onFirstPage=header_footer, onLaterPages=header_footer)
    print("wrote", filename)

if __name__ == "__main__":
    build("VENDOR_CONTRACT_ONE_PAGE.pdf", summary_story())
    build("VENDOR_CONTRACT_SUMMARY_AND_FULL.pdf",
          summary_story() + [PageBreak()] + md_to_story(os.path.join(HERE, "VENDOR_AGREEMENT.md")))
