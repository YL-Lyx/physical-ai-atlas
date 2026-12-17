@echo off
cd /d "%~dp0"
python server\atlas_server.py --open %*
