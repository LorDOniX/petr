
// ***** Shadow

// *********** Model declaration
#declare Model2 = union {

    cone { <-6, 0, 0> 5 <5.6, 0, 0> 0.7 }

    torus { 4.8 1
        rotate 90*z
        translate -6*x
    }

    torus { 3 1
        rotate 90*z
    }

    union {
        cylinder { <5.6, 0, 0> <7.8, 0, 0> 0.3 }
        sphere { <7.8, 0, 0> 1 }
    }
}
