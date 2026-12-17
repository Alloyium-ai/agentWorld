"""Coinfall's three animated district markers, original agentWorld art, Apache-2.0."""
from math import cos, pi, sin
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from rigid import Part, export, finish, palette, point

finish("Honey", "FFB029", .33, .42)
finish("Bronze", "B75510", .41, .45)
finish("Ivory", "FFF3AF")
finish("Ice", "CEF7FF")
finish("Mint", "49FFEB")
finish("Iris", "A689FF")
finish("Indigo", "5442BC")
finish("Berry", "FF309A")
finish("Night", "2B164C")


def disc(part, color, r, thickness, y=0, n=32):
    part.prism(color, [(r*cos(i*2*pi/n), y+r*sin(i*2*pi/n)) for i in range(n)], thickness)


# A milled coin with a recessed field and raised, double-sided lettering.
coin = Part("Mint")
disc(coin, "Bronze", 1.87, .32)
disc(coin, "Honey", 1.82, .38)
disc(coin, "Ivory", 1.71, .4)
disc(coin, "Bronze", 1.64, .42)
for i in range(32):
    a = i*pi/16
    r = 1.30 if i % 4 == 0 else 1.44
    coin.prism("Honey", [(d*cos(t), d*sin(t)) for d, t in
                         [(r,a-.024), (1.58,a-.036), (1.58,a+.036), (r,a+.024)]], .448)
for side in (-1, 1):
    z = side*.25
    for x in (-.29, .11):
        for y in (-1, 1):
            coin.slab("Ivory", x*side, y, .15, .34, .12, z)
    coin.slab("Ivory", -.411*side, 0, .34, 1.68, .119, z)
    for y in [-.816, 0, .816]:
        coin.slab("Ivory", -.21*side, y, 1.062, .196, .12, z)
    for sign in (-1, 1):
        coin.prism("Ivory", [(side*(x if sign == 1 else x*1.14), sign*y) for x, y in
                            [(.22,.098), (.4,.19), (.44,.404), (.4,.62), (.21,.718),
                             (.21,.913), (.53,.862), (.704,.70), (.763,.414), (.71,.175),
                             (.55,.015), (.21,-.084)]], .124, z)
coin.save()

# Split octahedron. The waist bends towards its own shallow point to
# catch light separately above and below the diagonal seam.
ether = Part("Aether")


def cut(part, key, *vertices):
    face = part.mesh.faces.new([part.mesh.verts.new(point(*v)) for v in vertices])
    face.material_index = list(palette).index(key)


for offset, top, bottom, colors, under in [
        (.29, 2.1, -.35, ["Ice","Iris","Mint","Iris"], "Indigo"),
        (-.02, -.66, -2.02, ["Indigo","Iris","Indigo","Ice"], "Iris")]:
    rim = [(1.45*cos(i*pi/2), offset, 1.45*sin(i*pi/2)) for i in range(4)]
    for i in range(4):
        cut(ether, colors[i], (0,top,0), rim[i], rim[i-1])
        cut(ether, under if i % 2 else "Mint", (0,bottom,0), rim[i-1], rim[i])
for side in (-1, 1):
    for r, y, h in [(1.68, .95, .36), (1.99, .49, .16), (1.51, -1.02, .26)]:
        ether.gem("Ice" if y > 0 else "Mint", r*side, y, h*.44, h, .11)
ether.save()

# A tin toy rocket with swept fins and a two-sided porthole.
rocket = Part("Comet")
for side in (-1, 1):
    rocket.prism("Berry", [(side*x,y) for x,y in [(.39,.33), (1.02,-.36), (1.1,-1.24),
                                                 (.59,-.76), (.38,-.76)]], .36, bevel=.05)
rocket.prism("Honey", [(-.36,-.89),(.36,-.89),(.28,-1.52),(0,-2.05),(-.28,-1.52)], .22)
rocket.prism("Ivory", [(-.2,-.89),(.2,-.89),(0,-1.64)], .24)
rocket.slab("Indigo", 0, -.85, 1.1, .34, .66, bevel=.065)
rocket.prism("Ice", [(-.49,-.73),(.49,-.73),(.7,.28),(.61,.97),(-.61,.97),(-.7,.28)],
             .75, bevel=.115)
rocket.prism("Berry", [(-.61,.95),(.61,.95),(.46,1.38),(0,2.06),(-.46,1.38)], .69, bevel=.084)
rocket.slab("Mint", 0, -.59, 1.11, .13, .8)
for key, r, depth in [("Indigo",.456,.8), ("Night",.37,.85), ("Mint",.28,.89)]:
    disc(rocket, key, r, depth, .316, 12)
rocket.gem("Ice", -.093, .41, .065, .105, .91)
rocket.save()
export()
