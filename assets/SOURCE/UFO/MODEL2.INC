
// ----------- Window
#declare Cylin = intersection {
    cylinder { <0, -9, 0>, <0, 9, 0>, 1.6 }
    torus { 7.1, 1.8 rotate -90*x }
}

// ************ Model declaration
#declare Model2 = union {

    torus { 6.7, 1.8
        rotate -90*x
    }

    sphere { <0, 0, 0>, 6 }

    object { Cylin }
    object { Cylin rotate 45*z }
    object { Cylin rotate 90*z }
    object { Cylin rotate 135*z }

    scale <1, 1, 0.6>
}
