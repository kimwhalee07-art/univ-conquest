#!/usr/bin/env python3
"""서울 25개 자치구 GeoJSON -> '대학점령' 픽셀풍 SVG 구역 데이터 생성기
- 대학이 2개 이상인 자치구는 보로노이(Voronoi)로 생활권 분할
- 좌표를 4px 격자에 스냅해 각진 도트(Pixel) 느낌의 SVG path 생성
- 출력: js/map_data.js, data/zones.json
"""
import json, math, os
from shapely.geometry import shape, MultiPoint, Polygon, MultiPolygon
from shapely.ops import unary_union
import shapely

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GEO = os.path.join(BASE, "data", "seoul_geo.json")

W = 1000.0
MARGIN = 34.0
GRID = 4.0

GU_SLUG = {
    "강남구": "gangnam", "강동구": "gangdong", "강북구": "gangbuk", "강서구": "gangseo",
    "관악구": "gwanak", "광진구": "gwangjin", "구로구": "guro", "금천구": "geumcheon",
    "노원구": "nowon", "도봉구": "dobong", "동대문구": "dongdaemun", "동작구": "dongjak",
    "마포구": "mapo", "서대문구": "seodaemun", "서초구": "seocho", "성동구": "seongdong",
    "성북구": "seongbuk", "송파구": "songpa", "양천구": "yangcheon", "영등포구": "yeongdeungpo",
    "용산구": "yongsan", "은평구": "eunpyeong", "종로구": "jongno", "중구": "junggu", "중랑구": "jungnang",
}

# id, 이름, 배지문구, 상징색, 자치구, 구역명, 라벨, 위도, 경도
UNIS = [
    ("snu", "서울대학교", "서울", "#2B59C3", "관악구", "관악·서울대권", "관악", 37.4599, 126.9520),
    ("yonsei", "연세대학교", "연세", "#1F4FD8", "서대문구", "신촌·연세권", "신촌", 37.5572, 126.9386),
    ("korea", "고려대학교", "고려", "#D21F3C", "성북구", "안암·고려권", "안암", 37.5894, 127.0327),
    ("sogang", "서강대학교", "서강", "#F0563A", "마포구", "신수·서강권", "신수", 37.5512, 126.9407),
    ("ewha", "이화여자대학교", "이화", "#2FA35B", "서대문구", "대현·이화권", "대현", 37.5623, 126.9469),
    ("skku", "성균관대학교", "성균", "#0E8A5F", "종로구", "혜화·성균관권", "혜화", 37.5876, 126.9930),
    ("hanyang", "한양대학교", "한양", "#2A86E0", "성동구", "행당·한양권", "행당", 37.5559, 127.0440),
    ("cau", "중앙대학교", "중앙", "#E23B4E", "동작구", "흑석·중앙권", "흑석", 37.5048, 126.9550),
    ("kyunghee", "경희대학교", "경희", "#7C4DE0", "동대문구", "회기·경희권", "회기", 37.5965, 127.0515),
    ("hufs", "한국외국어대학교", "외대", "#0E9BB8", "동대문구", "이문·외대권", "이문", 37.5960, 127.0645),
    ("uos", "서울시립대학교", "시립", "#3B82F6", "동대문구", "전농·시립권", "전농", 37.5841, 127.0540),
    ("konkuk", "건국대학교", "건국", "#1E9B4B", "광진구", "화양·건국권", "화양", 37.5417, 127.0780),
    ("dongguk", "동국대학교", "동국", "#F07A1F", "중구", "필동·동국권", "필동", 37.5580, 126.9980),
    ("hongik", "홍익대학교", "홍익", "#E0479E", "마포구", "서교·홍익권", "서교", 37.5512, 126.9245),
    ("kookmin", "국민대학교", "국민", "#2F6FE0", "성북구", "정릉숲·국민권", "국민", 37.6105, 126.9975),
    ("soongsil", "숭실대학교", "숭실", "#1E88C8", "동작구", "상도·숭실권", "상도", 37.4961, 126.9575),
    ("sejong", "세종대학교", "세종", "#C92A2A", "광진구", "군자·세종권", "군자", 37.5509, 127.0738),
    ("kwangwoon", "광운대학교", "광운", "#2A4FB8", "노원구", "월계·광운권", "월계", 37.6195, 127.0583),
    ("myongji", "명지대학교", "명지", "#0F8FA8", "서대문구", "남가좌·명지권", "명지", 37.5805, 126.9240),
    ("sangmyung", "상명대학교", "상명", "#4C9BF5", "종로구", "홍지·상명권", "상명", 37.6024, 126.9555),
    ("seoultech", "서울과학기술대학교", "과기", "#12B6D6", "노원구", "공릉·과기권", "공릉", 37.6317, 127.0780),
    ("swu", "서울여자대학교", "서여", "#7ABF1E", "노원구", "공릉·서울여권", "서울여", 37.6284, 127.0835),
    ("sungshin", "성신여자대학교", "성신", "#6366F1", "성북구", "돈암·성신권", "성신", 37.5925, 127.0170),
    ("sookmyung", "숙명여자대학교", "숙명", "#B81D5B", "용산구", "청파·숙명권", "숙명", 37.5455, 126.9640),
    ("duksung", "덕성여자대학교", "덕성", "#0FA898", "도봉구", "쌍문·덕성권", "쌍문", 37.6520, 127.0160),
    ("dongduk", "동덕여자대학교", "동덕", "#A855F7", "성북구", "하월곡·동덕권", "동덕", 37.6060, 127.0415),
    ("sahmyook", "삼육대학교", "삼육", "#1FA84A", "노원구", "화랑·삼육권", "삼육", 37.6430, 127.1065),
    ("seokyeong", "서경대학교", "서경", "#0C93D6", "성북구", "정릉·서경권", "서경", 37.6135, 127.0065),
    ("hansung", "한성대학교", "한성", "#2C4A9E", "성북구", "삼선·한성권", "한성", 37.5825, 127.0100),
    ("catholic", "가톨릭대학교", "가톨", "#1E5AA8", "서초구", "반포·가톨릭권", "가톨", 37.5050, 127.0040),
    ("knsu", "한국체육대학교", "체대", "#0F9E86", "송파구", "잠실·체대권", "체대", 37.5195, 127.1250),
    ("chugye", "추계예술대학교", "추계", "#F4536B", "서대문구", "홍은·추계권", "추계", 37.5780, 126.9350),
    ("snue", "서울교육대학교", "교대", "#3A7BD5", "서초구", "서초·교대권", "교대", 37.4900, 127.0140),
    ("chongshin", "총신대학교", "총신", "#6B7A99", "동작구", "사당·총신권", "총신", 37.4900, 126.9800),
    ("puts", "장로회신학대학교", "장신", "#9A5B2E", "광진구", "광장·장신권", "장신", 37.5418, 127.1075),
]

geo = json.load(open(GEO, encoding="utf-8"))
features = {f["properties"]["name"]: shape(f["geometry"]).buffer(0) for f in geo["features"]}

all_geom = unary_union(list(features.values()))
minx, miny, maxx, maxy = all_geom.bounds
lat_mid = (miny + maxy) / 2
coslat = math.cos(math.radians(lat_mid))
span_x = (maxx - minx) * coslat
span_y = (maxy - miny)
scale = (W - 2 * MARGIN) / span_x
H = round((span_y * scale + 2 * MARGIN) / 4) * 4


def proj(lng, lat):
    x = MARGIN + (lng - minx) * coslat * scale
    y = MARGIN + (maxy - lat) * scale
    return (x, y)


def snap(v, g=GRID):
    return round(v / g) * g


def geom_to_path(geom):
    """Polygon/MultiPolygon -> 픽셀 격자 스냅 SVG path"""
    parts = []
    polys = list(geom.geoms) if isinstance(geom, MultiPolygon) else [geom]
    polys.sort(key=lambda p: p.area, reverse=True)
    for poly in polys[:1]:
        rings = [poly.exterior] + list(poly.interiors)
        for ring in rings:
            pts = []
            for lng, lat in ring.coords:
                x, y = proj(lng, lat)
                p = (snap(x), snap(y))
                if not pts or pts[-1] != p:
                    pts.append(p)
            if pts[0] == pts[-1]:
                pts.pop()
            if len(pts) < 3:
                continue
            d = "M" + " L".join(f"{int(x)},{int(y)}" for x, y in pts) + " Z"
            parts.append(d)
    return " ".join(parts)


# 자치구별 대학 목록
by_gu = {}
for u in UNIS:
    by_gu.setdefault(u[4], []).append(u)

zones = []
schools = []

for gu, geom in features.items():
    unis = by_gu.get(gu, [])
    slug = GU_SLUG[gu]
    if len(unis) <= 1:
        if len(unis) == 1:
            u = unis[0]
            zid = slug
            zname = u[5]
            label = u[6]
        else:
            zid = slug
            zname = gu
            label = gu
        geom_s = geom.simplify(0.00035, preserve_topology=True)
        if geom_s.is_empty:
            geom_s = geom
        zones.append(dict(id=zid, name=zname, label=label, gu=gu, geom=geom_s, unis=[u[0] for u in unis]))
    else:
        pts = [proj(u[7 + 0], u[7 + 1]) for u in unis]  # placeholder (not used)
        ll = [(u[8], u[7]) for u in unis]  # (lng, lat)
        mp = MultiPoint(ll)
        vor = shapely.voronoi_polygons(mp, extend_to=geom.envelope.buffer(0.01))
        cells = list(vor.geoms)
        for u in unis:
            pt = shapely.Point(u[8], u[7])
            cell = min(cells, key=lambda c: c.distance(pt) if not c.contains(pt) else 0)
            piece = cell.intersection(geom)
            if piece.is_empty:
                piece = geom
            if isinstance(piece, MultiPolygon):
                piece = max(piece.geoms, key=lambda p: p.area)
            piece = piece.simplify(0.00025, preserve_topology=True)
            if piece.is_empty:
                piece = geom
            zones.append(dict(id=f"{slug}-{u[0]}", name=u[5], label=u[6], gu=gu, geom=piece, unis=[u[0]]))

out_zones = []
for z in zones:
    g = z["geom"]
    path = geom_to_path(g)
    c = g.centroid
    if not g.contains(c) or g.geom_type != "Polygon":
        c = g.representative_point()
    cx, cy = proj(c.x, c.y)
    minxa, minya, maxxa, maxya = g.bounds
    x1, y1 = proj(minxa, maxya)
    x2, y2 = proj(maxxa, minya)
    out_zones.append({
        "id": z["id"], "name": z["name"], "label": z["label"], "gu": z["gu"],
        "path": path,
        "center": [round(cx, 1), round(cy, 1)],
        "bbox": [round(x1, 1), round(y1, 1), round(x2 - x1, 1), round(y2 - y1, 1)],
        "area": round(g.area * 1e6, 1),
        "unis": z["unis"],
    })

out_unis = []
for u in UNIS:
    x, y = proj(u[8], u[7])
    out_unis.append({
        "id": u[0], "name": u[1], "short": u[2], "color": u[3], "gu": u[4],
        "zoneName": u[5], "label": u[6], "pos": [round(x, 1), round(y, 1)],
        "hqId": "hq-" + u[0],
    })

# 서울 25개 자치구 굵은 경계선 레이어 — 같은 구에 속한 생활권 조각들의 합집합 외곽선
# (구역 path와 같은 4px 격자·같은 단순화 도형에서 나오므로 생활권 경계와 정확히 겹친다)
gu_geoms = {}
for z in zones:
    gu_geoms.setdefault(z["gu"], []).append(z["geom"])

out_gu_borders = []
for f in geo["features"]:
    gu = f["properties"]["name"]
    if gu not in gu_geoms:
        continue
    g = unary_union(gu_geoms[gu])
    if isinstance(g, MultiPolygon):
        g = max(g.geoms, key=lambda p: p.area)
    path = geom_to_path(g)
    c = g.centroid
    if not g.contains(c) or g.geom_type != "Polygon":
        c = g.representative_point()
    cx, cy = proj(c.x, c.y)
    minxa, minya, maxxa, maxya = g.bounds
    x1, y1 = proj(minxa, maxya)
    x2, y2 = proj(maxxa, minya)
    out_gu_borders.append({
        "gu": gu,
        "path": path,
        "center": [round(cx, 1), round(cy, 1)],
        "bbox": [round(x1, 1), round(y1, 1), round(x2 - x1, 1), round(y2 - y1, 1)],
        "area": round(g.area * 1e6, 1),
        "zoneCount": len(gu_geoms[gu]),
    })

# 자치구가 2개 이상 생활권으로 쪼개진 구 — 대표 라벨(구 이름)이 특히 필요한 구
SPLIT_GUS = [g for g in out_gu_borders if g["zoneCount"] >= 2]

print("gu_borders", len(out_gu_borders), "split", len(SPLIT_GUS), [g["gu"] for g in SPLIT_GUS])
for gb in out_gu_borders:
    print(f"  {gb['gu']:6s} zones={gb['zoneCount']} bbox={gb['bbox']} center={gb['center']}")

data = {"width": W, "height": H, "zones": out_zones, "universities": out_unis, "gu_borders": out_gu_borders}

os.makedirs(os.path.join(BASE, "js"), exist_ok=True)
with open(os.path.join(BASE, "data", "zones.json"), "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=1)
with open(os.path.join(BASE, "js", "map_data.js"), "w", encoding="utf-8") as f:
    f.write("// AUTO-GENERATED by scripts/build_map.py — 서울 25개 자치구 기반 구역 좌표\n")
    f.write("window.MAP_DATA = ")
    json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    f.write(";\n")

print("size", W, H, "zones", len(out_zones), "unis", len(out_unis))
for z in out_zones:
    print(f"{z['id']:28s} {z['name']:16s} area={z['area']:8.1f} center={z['center']} bbox={z['bbox']}")
