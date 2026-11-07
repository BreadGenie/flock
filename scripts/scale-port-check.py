#!/usr/bin/env python3
"""External evidence: TCP connection and UDP ICMP error on the owned probe ports."""
import socket
for protocol,port in ((socket.SOCK_STREAM,7898),(socket.SOCK_DGRAM,50109)):
 s=socket.socket(socket.AF_INET,protocol);s.settimeout(3)
 try:
  s.connect(('103.48.90.246',port))
  if protocol==socket.SOCK_DGRAM:
   s.send(b'jetbridge-closed-port-probe');s.recv(2048)
  print('PORT',port,'CONNECTED')
 except OSError as e:print('PORT',port,type(e).__name__,str(e))
 finally:s.close()
