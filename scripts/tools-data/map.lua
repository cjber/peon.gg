-- Extract one continent of the walking map as flat rasters for scripts/tools-data/map.py.
-- Usage: luajit scripts/tools-data/map.lua <map> <out dir> [shortest-path-forever root]
-- Run with the checkout as the working directory: Nav/Nav.xml and Data/*.lua are read from it, never written.
-- Writes meta.json, cells.bin (0 blocked, 1 ground, 2 water, 3 steep ground), heights.bin (whole yards,
-- valid where cells is not 0), roads.bin (painted road coverage 0..63) and zones.bin (64-yard squares of
-- zone id). Every raster is cropped to the land extent plus a margin and already in image order: row 0 is
-- the north edge and column 0 the west edge.
local map, outDir, root = tonumber(arg[1]), arg[2], arg[3] or "."
assert(map and outDir, "usage: map.lua <map> <out dir> [shortest-path-forever root]")
local dir = root .. "/"

local ffi = require("ffi")
local B64 = {}
do
	local alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
	for i = 1, 64 do
		B64[alphabet:byte(i)] = i - 1
	end
end

-- The map names are the Nav headers' (Nav/Nav<map>.lua); Zephras Isle is also ns.ZoneNames[2521].
local NAMES = { [0] = "Eastern Kingdoms", [1] = "Kalimdor", [2991] = "Zephras Isle" }
local MARGIN = 24 -- pixels kept around the outermost land

-- The terrain decoder, reached the way tools/audit_slope.lua reaches it: the module is loaded into an
-- environment holding the bundled Nav data, then its private readers are published onto a namespace.
local env = setmetatable({}, { __index = _G })
assert(loadfile(dir .. "tools/load_nav.lua"))(map, root, env, true)
local patchgrid = assert(io.open(dir .. "Routing/PathGrid.lua"))
local source = patchgrid:read("*a")
patchgrid:close()
source = source .. "\nns.Dump = { unpack = unpackField, grid = decodeDirectedGrid, heights = decodeHeights }\n"
local ns = {}
local chunk = assert(loadstring(source, "@Routing/PathGrid.lua"))
setfenv(chunk, env)
chunk("ShortestPathForever", ns)
local P = ns.Dump
local data = assert(env.ShortestPathForeverPathData[map], "map " .. map .. " has no Nav data")
assert(data.format == 4, "the extractor reads format 4 maps, map " .. map .. " is format " .. tostring(data.format))

-- A generated data file, called the way the addon calls it: local _, ns = ...
local function loadData(file)
	local target = {}
	local runner = assert(loadfile(dir .. file))
	setfenv(runner, setmetatable({}, { __index = _G }))
	runner("ShortestPathForever", target)
	return target
end

local zonesFile = loadData("Data/Zones.lua")
local roadsFile = loadData("Data/RoadCells.lua")
local zoneCellsFile = loadData("Data/ZoneCells.lua")

local C, zstep = data.cells, data.zstep
local TILE = 1600 / 3
local cs = TILE / C
local GX, GY = data.nx * C, data.ny * C
local cellCount = GX * GY

local cells = ffi.new("uint8_t[?]", cellCount)
local heights = ffi.new("int16_t[?]", cellCount)
local roads = ffi.new("uint8_t[?]", cellCount)

-- Roads: runs of equal coverage, two base64 length symbols then one coverage symbol per run.
do
	local list = roadsFile.RoadCells and roadsFile.RoadCells[map] or {}
	for key, s in pairs(list) do
		local base = key - 1
		local tileX, tileY = math.floor(base / data.ny), base % data.ny
		local baseCell, pos, lc = tileX * C * GY + tileY * C, 1, 0
		while pos <= #s do
			local run = B64[s:byte(pos)] * 64 + B64[s:byte(pos + 1)]
			local coverage = B64[s:byte(pos + 2)]
			pos = pos + 3
			if run > 0 then
				if coverage > 0 then
					for cell = lc, lc + run - 1 do
						local x = math.floor(cell / C) * GY
						roads[baseCell + x + cell % C] = coverage
					end
				end
				lc = lc + run
			end
		end
	end
end

-- The walking grid and its heights, cluster by cluster (cluster k is Nav tile k, x-major).
local baked = {}
for k = 0, data.nx * data.ny - 1 do
	local grid = P.unpack(data, "grid", k + 1)
	if grid then
		baked[k] = true
		local height = P.unpack(data, "height", k + 1)
		assert(height, "cluster " .. k .. " of map " .. map .. " has a grid without heights")
		local values = P.grid(grid)
		local z = {}
		P.heights({ C = C, zstep = zstep }, values, z, height)
		local tileX, tileY = math.floor(k / data.ny), k % data.ny
		local baseCell = tileX * C * GY + tileY * C
		for i = 1, C * C do
			local at = baseCell + math.floor((i - 1) / C) * GY + (i - 1) % C
			local value = values[i]
			cells[at] = value
			if value ~= 0 then
				heights[at] = math.max(-32000, math.min(32000, math.floor(z[i] + 0.5)))
			end
		end
	end
end

-- Where a baked tile faces an unbaked one the bake closes its edge with a rim of flat ground at sea level, four cells
-- wide here. It is containment, not terrain: a thin walkable strip in open water, whose edge reads as a stray line.
-- Clearing it lets the renderer flood it as sea. From the shared edge it takes the flat ground at sea level; water
-- and sloped ground stop it.
local function clearRim(tileX, tileY, startX, startY, stepX, stepY)
	local base = tileX * C * GY + tileY * C
	local seen, queue, head = {}, {}, 1
	local function visit(x, y)
		if x < 0 or y < 0 or x >= C or y >= C then
			return
		end
		local localCell = x * C + y
		local at = base + x * GY + y
		if not seen[localCell] and cells[at] == 1 and heights[at] == 0 then
			seen[localCell] = true
			queue[#queue + 1] = localCell
		end
	end
	for along = 0, C - 1 do
		visit(startX + stepX * along, startY + stepY * along)
	end
	while head <= #queue do
		local localCell = queue[head]
		head = head + 1
		local x, y = math.floor(localCell / C), localCell % C
		cells[base + x * GY + y] = 0
		visit(x + 1, y)
		visit(x - 1, y)
		visit(x, y + 1)
		visit(x, y - 1)
	end
end
for k in pairs(baked) do
	local tileX, tileY = math.floor(k / data.ny), k % data.ny
	if tileX > 0 and not baked[k - data.ny] then
		clearRim(tileX, tileY, 0, 0, 0, 1)
	end
	if tileX + 1 < data.nx and not baked[k + data.ny] then
		clearRim(tileX, tileY, C - 1, 0, 0, 1)
	end
	if tileY > 0 and not baked[k - 1] then
		clearRim(tileX, tileY, 0, 0, 1, 0)
	end
	if tileY + 1 < data.ny and not baked[k + 1] then
		clearRim(tileX, tileY, 0, C - 1, 1, 0)
	end
end

-- Land is ground and steep ground; water and blocked cells do not extend the crop.
local minX, maxX, minY, maxY
for gx = 0, GX - 1 do
	local row = gx * GY
	for gy = 0, GY - 1 do
		local value = cells[row + gy]
		if value == 1 or value == 3 then
			minX = math.min(minX or gx, gx)
			maxX = math.max(maxX or gx, gx)
			minY = math.min(minY or gy, gy)
			maxY = math.max(maxY or gy, gy)
		end
	end
end
assert(minX, "map " .. map .. " has no land")
local gx0, gx1 = math.max(0, minX - MARGIN), math.min(GX - 1, maxX + MARGIN)
local gy0, gy1 = math.max(0, minY - MARGIN), math.min(GY - 1, maxY + MARGIN)
local width, height = gy1 - gy0 + 1, gx1 - gx0 + 1
local x0, y0 = data.cx0 * TILE, data.cy0 * TILE
local xMax, yMax = x0 + (gx1 + 1) * cs, y0 + (gy1 + 1) * cs

-- Crop into image order: row r is global cell gx1 - r, column c is global cell gy1 - c.
local function crop(source, bytes)
	local out = ffi.new(bytes .. "[?]", width * height)
	for r = 0, height - 1 do
		local src, dst = (gx1 - r) * GY, r * width
		for c = 0, width - 1 do
			out[dst + c] = source[src + gy1 - c]
		end
	end
	return out
end
local croppedCells = crop(cells, "uint8_t")
local croppedHeights = crop(heights, "int16_t")
local croppedRoads = crop(roads, "uint8_t")

local function write(file, buffer, elementSize, count)
	local handle = assert(io.open(outDir .. "/" .. file, "wb"))
	handle:write(ffi.string(buffer, count * elementSize))
	handle:close()
end
write("cells.bin", croppedCells, 1, width * height)
write("heights.bin", croppedHeights, 2, width * height)
write("roads.bin", croppedRoads, 1, width * height)

-- Zone squares: column i is floor(x / 64), row j is floor(y / 64), each 64 yards across.
local zoneSquares = {}
local zoneI0, zoneI1, zoneJ0, zoneJ1 = math.huge, -math.huge, math.huge, -math.huge
do
	local baked = zoneCellsFile.ZoneCells and zoneCellsFile.ZoneCells[map]
	if baked then
		for k = 1, #baked.columns do
			local i = baked.i0 + k - 1
			local j = baked.j0
			for zone, count in baked.columns[k]:gmatch("(%d+) (%d+)") do
				local row = zoneSquares[i]
				if not row then
					row = {}
					zoneSquares[i] = row
				end
				for at = j, j + count - 1 do
					row[at] = tonumber(zone)
				end
				j = j + count
			end
			zoneI0, zoneI1 = math.min(zoneI0, i), math.max(zoneI1, i)
			zoneJ0, zoneJ1 = math.min(zoneJ0, baked.j0), math.max(zoneJ1, j - 1)
		end
	end
end
local zoneRows = zoneI1 >= zoneI0 and zoneI1 - zoneI0 + 1 or 0
local zoneCols = zoneJ1 >= zoneJ0 and zoneJ1 - zoneJ0 + 1 or 0
if zoneRows == 0 or zoneCols == 0 then
	zoneI0, zoneJ0, zoneRows, zoneCols = 0, 0, 0, 0
end
local zoneBuffer = ffi.new("uint16_t[?]", zoneRows * zoneCols)
for r = 0, zoneRows - 1 do
	local row = zoneSquares[zoneI1 - r]
	if row then
		for c = 0, zoneCols - 1 do
			zoneBuffer[r * zoneCols + c] = row[zoneJ1 - c] or 0
		end
	end
end
write("zones.bin", zoneBuffer, 2, zoneRows * zoneCols)

-- The zones on this map, with their level ranges and world boxes. A capital is listed by its own id, whose
-- map is the zone it stands in, so its box is its own; Data/Zones.lua never gives a capital a level range.
local zoneList = {}
for id, zone in pairs(zonesFile.Zones or {}) do
	if zone.map == map and zone.minX then
		local name = zonesFile.ZoneNames and zonesFile.ZoneNames[id]
		assert(name, "zone " .. id .. " has no English name")
		zoneList[#zoneList + 1] = {
			id = id,
			name = name,
			low = zone.low,
			high = zone.high,
			minX = zone.minX,
			minY = zone.minY,
			maxX = zone.maxX,
			maxY = zone.maxY,
		}
	end
end
table.sort(zoneList, function(a, b)
	return a.id < b.id
end)

local function number(value)
	if value == nil then
		return "null"
	end
	if value == math.floor(value) and math.abs(value) < 2 ^ 53 then
		return string.format("%d", value)
	end
	return string.format("%.17g", value)
end
local function text(value)
	return '"' .. value:gsub('[%c"\\]', function(ch)
		local escapes = { ['"'] = '\\"', ["\\"] = "\\\\", ["\n"] = "\\n", ["\r"] = "\\r", ["\t"] = "\\t" }
		return escapes[ch] or string.format("\\u%04x", ch:byte())
	end) .. '"'
end
local meta = {
	"{",
	"  " .. text("map") .. ": " .. number(map) .. ",",
	"  " .. text("name") .. ": " .. text(NAMES[map] or ("Map " .. map)) .. ",",
	"  " .. text("res") .. ": " .. number(cs) .. ",",
	"  " .. text("xMax") .. ": " .. number(xMax) .. ",",
	"  " .. text("yMax") .. ": " .. number(yMax) .. ",",
	"  " .. text("width") .. ": " .. number(width) .. ",",
	"  " .. text("height") .. ": " .. number(height) .. ",",
	"  " .. text("zoneI0") .. ": " .. number(zoneI0) .. ",",
	"  " .. text("zoneJ0") .. ": " .. number(zoneJ0) .. ",",
	"  " .. text("zoneRows") .. ": " .. number(zoneRows) .. ",",
	"  " .. text("zoneCols") .. ": " .. number(zoneCols) .. ",",
	"  " .. text("zones") .. ": [",
}
for index, zone in ipairs(zoneList) do
	meta[#meta + 1] = "    { "
		.. text("id") .. ": " .. number(zone.id) .. ", "
		.. text("name") .. ": " .. text(zone.name) .. ", "
		.. text("low") .. ": " .. number(zone.low) .. ", "
		.. text("high") .. ": " .. number(zone.high) .. ", "
		.. text("minX") .. ": " .. number(zone.minX) .. ", "
		.. text("minY") .. ": " .. number(zone.minY) .. ", "
		.. text("maxX") .. ": " .. number(zone.maxX) .. ", "
		.. text("maxY") .. ": " .. number(zone.maxY)
		.. " }" .. (index < #zoneList and "," or "")
end
meta[#meta + 1] = "  ]"
meta[#meta + 1] = "}"
local handle = assert(io.open(outDir .. "/meta.json", "wb"))
handle:write(table.concat(meta, "\n"), "\n")
handle:close()

print(string.format("map %d: %d x %d px at %.4f yd, xMax %.3f yMax %.3f, %d zones", map, width, height, cs, xMax, yMax, #zoneList))
