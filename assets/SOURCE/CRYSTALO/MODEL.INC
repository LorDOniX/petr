
#declare N1 = cylinder { <0, 0, 0> <0, 1, 0> 0.2 }

#declare N2 = union {
    object { N1 }
    object { N1 rotate 40*z rotate 38*x translate y }
    object { N1 rotate -50*z rotate 42*x translate y }
    object { N1 rotate -38*x translate y }
}

#declare N3 = union {
    object { N1 }
    object { N2 rotate 56*y rotate 60*z rotate 23*x translate y }
    object { N1 rotate -63*z rotate 53*x translate y }
    object { N2 rotate 39*y rotate -63*x translate y }
}

#declare N4 = union {
    object { N1 }
    object { N1 rotate 43*y rotate 52*z rotate 57*x translate y }
    object { N2 rotate 37*y rotate -42*z rotate 42*x translate y }
    object { N3 rotate 56*y rotate -55*x translate y }
}

#declare N5 = union {
    object { N1 }
    object { N2 rotate 40*y rotate 54*z rotate 23*x translate y }
    object { N3 rotate 56*y rotate -35*z rotate 43*x translate y }
    object { N4 rotate 66*y rotate -42*x translate y }
}

#declare N6 = union {
    object { N1 }
    object { N3 rotate 33*y rotate 54*z rotate 48*x translate y }
    object { N4 rotate 44*y rotate -65*z rotate 54*x translate y }
    object { N5 rotate 53*y rotate -34*x translate y }
}

#declare Model = union {
    object { N6 }
    object { N6 rotate 90*z }
    object { N6 rotate -90*z rotate 90*y }
    object { N6 rotate 90*z rotate 180*y }
    object { N6 rotate -90*z rotate -90*y }
    object { N6 rotate 180*z }
    scale 1.9

    texture {
        pigment { MainColor }
        finish {
            phong 0.3
            phong_size 1
            ambient 0.1
            diffuse 1
        }

    }
}
