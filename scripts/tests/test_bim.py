import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from publish_bim import relocate_ifc  # noqa: E402

SAMPLE = """#18=IFCPROJECTEDCRS('EPSG:32760','EPSG:32760 - WGS 84 / UTM zone 60S','WGS 84',$,$,$,#19);
#20=IFCMAPCONVERSION(#11,#18,729013.3488297004,9063992.684697364,1.3000000000000018,0.4999999999999999,0.8660254037844387,0.001);
"""


class RelocateIfcTests(unittest.TestCase):
    def test_rewrites_crs_and_origin_but_keeps_rotation_and_scale(self):
        out = relocate_ifc(SAMPLE, 663317.9, 2743269.9, 659.2)
        self.assertIn("IFCPROJECTEDCRS('EPSG:32638','EPSG:32638 - WGS 84 / UTM zone 38N','WGS 84'", out)
        self.assertIn("IFCMAPCONVERSION(#11,#18,663317.9000,2743269.9000,659.200,0.4999999999999999,0.8660254037844387,0.001);", out)

    def test_rejects_files_without_georeferencing(self):
        with self.assertRaises(ValueError):
            relocate_ifc("#1=IFCPROJECT('x');", 0, 0, 0)


if __name__ == "__main__":
    unittest.main()
