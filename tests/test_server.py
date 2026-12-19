import unittest
from unittest.mock import patch
import server
class ServerTests(unittest.TestCase):
 def test_profile_validation(self):
  self.assertEqual(server.validate_profile({'host':'box','port':'2222'})['port'],2222)
  with self.assertRaises(ValueError): server.validate_profile({'host':'-oProxyCommand evil'})
  with self.assertRaises(ValueError): server.validate_profile({'host':'box','port':0})
 def test_parse_cpu_usage_and_network_traffic(self):
  raw='''===cpu===
100 20 30 40 10 0 0 0
===network===
2: eth0    inet 10.0.0.1/24
Inter-| Receive | Transmit
 eth0: 12345 2 3 4 5 6 7 8  98765 2 3 4 5 6 7 8'''
  prior={'total':180, 'idle':40}
  m=server.parse_output(raw, prior)
  self.assertEqual(m['cpu']['usage_percent'],50.0)
  self.assertEqual(m['network'][0], {'name':'eth0','address':'10.0.0.1/24','rx_bytes':12345,'tx_bytes':98765})
 def test_empty_data_is_detected(self):
  m=server.parse_output('===cpu===\n')
  self.assertEqual(m['cpu']['raw'],''); self.assertEqual(m['network'],[])
 @patch('server.subprocess.run')
 def test_refresh_uses_argument_list(self, run):
  run.return_value=type('R',(),{'returncode':0,'stdout':'===cpu===\n1 2','stderr':''})()
  ok,err,_=server.refresh({'host':'box','user':'alice','port':22})
  self.assertTrue(ok); self.assertEqual(run.call_args.args[0][0],'ssh'); self.assertIn('alice@box',run.call_args.args[0]); self.assertEqual(run.call_args.kwargs['timeout'],12)
if __name__=='__main__': unittest.main()
