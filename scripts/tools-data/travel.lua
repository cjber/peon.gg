-- Extract the fixed travel network for the website's route planner: the places a journey changes transport at
-- (boat and zeppelin docks, flight masters, portal ends), the directed rides between them and the walking
-- costs between places on one map, as site/tools/data/travel.json.
-- Usage: luajit scripts/tools-data/travel.lua <addons dir> <out dir>
-- <addons dir> is a shortest-path-forever checkout and is read only. Semantics follow Routing/Planner.lua: a
-- ride runs from a stop's departure to the next stop's arrival, every flight is a directed taxi path, and a
-- walk's reverse cost is its own when the bake recorded one.
-- A walk is [from, to, forward, back], zero-based indices into places, and an optional fifth element true marks
-- an estimated straight-line cost rather than a searched walk: the addon's own fallback for two fixed places on
-- a map with no walking bake (Routing/Planner.lua:56-59 and :90, the straight-line gap with its height).
local addons, outDir = arg[1], arg[2]
assert(addons and outDir, "usage: travel.lua <addons dir> <out dir>")
local dir = addons .. "/"

-- Load order and key naming as tools/bake_walks.lua and tools/walk_places.lua: Data/Walks.lua is keyed by the
-- places these files define.
local ns = {}
for _, file in ipairs({
	"Data/Routes.lua",
	"Data/Transports.lua",
	"Data/Taxi.lua",
	"Data/Portals.lua",
	"Data/Walks.lua",
}) do
	assert(loadfile(dir .. file))("ShortestPathForever", ns)
end

local function round(value)
	return math.floor(value + 0.5)
end

local function sortedKeys(values)
	local keys = {}
	for key in pairs(values) do
		keys[#keys + 1] = key
	end
	table.sort(keys)
	return keys
end

-- A dock's kind is the kind of the routes that stop there. No dock is shared between kinds. A dock one
-- neutral route calls at stays neutral even when a faction route calls there too, whichever is seen first.
local dockKind, dockFaction, dockSeen = {}, {}, {}
for _, id in ipairs(sortedKeys(ns.Routes)) do
	local route = ns.Routes[id]
	local faction = route.faction or route.guardedFaction or false
	for _, stop in ipairs(route.stops) do
		assert(dockKind[stop.dock] == nil or dockKind[stop.dock] == route.kind, "dock " .. stop.dock .. " has two kinds")
		dockKind[stop.dock] = route.kind
		if not dockSeen[stop.dock] then
			dockFaction[stop.dock], dockSeen[stop.dock] = faction, true
		elseif dockFaction[stop.dock] ~= faction then
			dockFaction[stop.dock] = false
		end
	end
end

-- World x grows north and y grows west; the eight points of the compass in screen terms.
local COMPASS = { "east", "north-east", "north", "north-west", "west", "south-west", "south", "south-east" }
local function direction(x, y, cx, cy)
	local angle = math.atan2(x - cx, cy - y)
	return COMPASS[math.floor(angle / (math.pi / 4) + 0.5) % 8 + 1]
end

-- The nearest flight master names a dock's harbour or town. A master further than this stands at another
-- place; those docks are named from the reviewed table instead, and one it misses stays "unknown".
local NEAREST = 1000
local taxiIDs = sortedKeys(ns.TaxiNodes)
local function nearestTaxi(dock)
	local best, bestDistance
	for _, id in ipairs(taxiIDs) do
		local node = ns.TaxiNodes[id]
		if node.map == dock.map then
			local distance = math.sqrt((node.x - dock.x) ^ 2 + (node.y - dock.y) ^ 2)
			if not bestDistance or distance < bestDistance then
				best, bestDistance = node, distance
			end
		end
	end
	if best and bestDistance <= NEAREST then
		return best.name:match("^[^,]+")
	end
end

-- Docks whose own data has no name and which stand further than NEAREST from a flight master, reviewed against
-- the routes that call there: 11398 is the Dalaran to Valanaar skyship and 11457 the Thunder Bluff to Zephras
-- Isle zeppelin (tools/gen_routes.py, CHANGELOG.md); 18 and 19 are the two ends of the Tanaris to Powderfuse
-- Port boat (Transport/CompanionTimetables.lua).
local REVIEWED = {
	[18] = "Tanaris",
	[19] = "Powderfuse Port",
	[20] = "Dalaran",
	[21] = "Valanaar",
	[23] = "Zephras Isle",
}
local KIND_NAME = {
	boat = "boat dock",
	zeppelin = "zeppelin tower",
	lift = "lift",
	tram = "tram station",
}

-- A lift or tram landing is named by its site and floor. A boat or zeppelin dock is named by its place and
-- kind, the way players say it: "Ratchet boat dock", "Great Lift, top".
local function dockBaseName(id, dock)
	if dock.site then
		if not dock.name then
			return dock.site
		end
		if dock.site == "Deeprun Tram" then
			return dock.site .. ", " .. dock.name
		end
		return dock.site .. ", " .. dock.name:lower()
	end
	local place = REVIEWED[id] or nearestTaxi(dock) or "unknown"
	return place .. " " .. assert(KIND_NAME[dockKind[id]], "dock " .. id .. " has no kind")
end

-- Places sharing a name are told apart by side where both sides have one (the Alliance and Horde flight
-- masters at one town), and otherwise by the way each lies from the others.
local function qualify(list)
	local groups, order = {}, {}
	for _, place in ipairs(list) do
		local key = place.map .. "\n" .. place.baseName
		if not groups[key] then
			groups[key] = {}
			order[#order + 1] = key
		end
		table.insert(groups[key], place)
	end
	local used = {}
	for _, key in ipairs(order) do
		local group = groups[key]
		local sides, allSided = {}, true
		for _, place in ipairs(group) do
			if place.faction then
				sides[place.faction] = true
			else
				allSided = false
			end
		end
		local sideCount = 0
		for _ in pairs(sides) do
			sideCount = sideCount + 1
		end
		for _, place in ipairs(group) do
			local name = place.baseName
			if #group > 1 then
				if allSided and sideCount > 1 then
					name = name .. " (" .. place.faction .. ")"
				else
					local cx, cy = 0, 0
					for _, other in ipairs(group) do
						cx, cy = cx + other.x, cy + other.y
					end
					name = name .. " (" .. direction(place.x, place.y, cx / #group, cy / #group) .. ")"
				end
			end
			assert(not used[name], "two places are named " .. name)
			used[name] = true
			place.name = name
		end
	end
end

local places = {}
local function addPlace(id, map, x, y, z, baseName, kind, faction, class, order)
	places[#places + 1] = {
		id = id,
		map = map,
		-- The site draws whole yards; the estimate below uses the addon's exact point, height included.
		x = round(x),
		y = round(y),
		z = z,
		exactX = x,
		exactY = y,
		baseName = baseName,
		kind = kind,
		faction = faction,
		class = class,
		order = order,
	}
end

for _, id in ipairs(sortedKeys(ns.Docks)) do
	local dock = ns.Docks[id]
	local point = dock.walk or dock
	addPlace("dock" .. id, point.map, point.x, point.y, point.z, dockBaseName(id, dock), "dock", dockFaction[id] or nil, nil, id)
end
for _, id in ipairs(taxiIDs) do
	local node = ns.TaxiNodes[id]
	addPlace("taxi" .. id, node.map, node.x, node.y, node.z, node.name, "flight", node.faction, node.class, id)
end
for index, portal in ipairs(ns.Portals) do
	-- The walk keys number a portal's two ends as 2n - 1 and 2n (tools/walk_places.lua).
	addPlace(
		"portal" .. (index * 2 - 1),
		portal.from.map,
		portal.from.x,
		portal.from.y,
		portal.from.z,
		portal.name,
		"portal",
		portal.faction,
		nil,
		index * 2 - 1
	)
	-- "Portal to Darnassus" ends at Darnassus, as Planner.PortalDestination reads it.
	addPlace(
		"portal" .. (index * 2),
		portal.to.map,
		portal.to.x,
		portal.to.y,
		portal.to.z,
		portal.name:gsub("^%a+ to ", ""),
		"portal",
		portal.faction,
		nil,
		index * 2
	)
end
local byID = {}
for _, place in ipairs(places) do
	byID[place.id] = place
end

local rides = {}
-- One route that visits the same dock twice in its loop offers more than one ride between the same pair of
-- docks: the quickest is the one a traveller takes.
local rideByStops = {}
local function addRide(scope, ride)
	local key = scope .. "|" .. ride.from .. ">" .. ride.to .. ">" .. ride.mode
	local previous = rideByStops[key]
	if previous == nil or ride.seconds < rides[previous].seconds then
		if previous then
			rides[previous] = ride
		else
			rides[#rides + 1] = ride
			rideByStops[key] = #rides
		end
	end
end

-- The path of a ride between two stops, as whole yards, or nil when the ride leaves its map or teleports
-- part way: a flat list of points cannot show where one line ends and the next begins.
local function ridePoints(route, stop, onward, fromMap)
	local period = route.period
	local span = (onward.arrive - stop.depart) % period
	-- A frame is reached at its arrival and left at its departure. The boarding stop's own frame is the one
	-- still standing there at the departure, so its place in the ride is measured from that departure.
	local chosen = {}
	for _, frame in ipairs(route.frames) do
		local arrive = (frame[1] - stop.depart) % period
		local depart = (frame[2] - stop.depart) % period
		if arrive <= span or depart <= span then
			chosen[#chosen + 1] = { at = math.min(arrive, depart), frame = frame }
		end
	end
	table.sort(chosen, function(a, b)
		return a.at < b.at
	end)
	local points, map = {}, nil
	for index, entry in ipairs(chosen) do
		local frame = entry.frame
		-- A flag anywhere but on the last frame means the next point is reached by teleport.
		if index < #chosen and frame[6] then
			return nil
		end
		if map ~= nil and frame[3] ~= map then
			return nil
		end
		map = frame[3]
		points[#points + 1] = round(frame[4])
		points[#points + 1] = round(frame[5])
	end
	if map ~= fromMap then
		return nil
	end
	-- One point is no line to draw.
	if #points < 4 then
		return nil
	end
	return points
end

for _, id in ipairs(sortedKeys(ns.Routes)) do
	local route = ns.Routes[id]
	local faction = route.faction or route.guardedFaction
	-- The Deeprun Tram's two routes are two trains on one line, so one ride per direction stands.
	local scope = route.kind == "tram" and "tram" or id
	for index, stop in ipairs(route.stops) do
		for offset = 1, #route.stops - 1 do
			local onward = route.stops[(index + offset - 1) % #route.stops + 1]
			local to = "dock" .. onward.dock
			if onward.dock ~= stop.dock and byID[to] then
				local fromMap, toMap = ns.Docks[stop.dock].map, ns.Docks[onward.dock].map
				addRide(scope, {
					from = "dock" .. stop.dock,
					to = to,
					mode = route.kind,
					-- RideTime: excludes the boarding stop's dwell and includes every stop in between.
					seconds = ((onward.arrive - stop.depart) % route.period) / 1000,
					period = route.period / 1000,
					faction = faction,
					class = nil,
					estimated = false,
					points = fromMap == toMap and ridePoints(route, stop, onward, fromMap) or nil,
				})
			end
		end
	end
end

for _, path in ipairs(ns.TaxiPaths) do
	local from, to = ns.TaxiNodes[path.from], ns.TaxiNodes[path.to]
	assert(from and to and byID["taxi" .. path.from] and byID["taxi" .. path.to], "a taxi path leaves the flight network")
	if from.faction and to.faction and from.faction ~= to.faction then
		-- No character can board both ends, so the path is no ride for anyone.
		io.stderr:write(("taxi path %d to %d joins %s to %s: dropped\n"):format(path.from, path.to, from.faction, to.faction))
	else
		local faction = from.faction or to.faction
		-- Points are flattened map/x/y triples, so a path that leaves its map cannot be drawn as one line.
		local points, map = {}, nil
		for index = 1, #path.points, 3 do
			local pointMap = path.points[index]
			if map ~= nil and pointMap ~= map then
				io.stderr:write(("taxi path %d to %d changes map: points dropped\n"):format(path.from, path.to))
				points = nil
				break
			end
			map = pointMap
			points[#points + 1] = round(path.points[index + 1])
			points[#points + 1] = round(path.points[index + 2])
		end
		if map ~= nil and map ~= from.map then
			io.stderr:write(("taxi path %d to %d is drawn on map %d, not its flight point's: points dropped\n"):format(path.from, path.to, map))
			points = nil
		end
		addRide("taxi" .. path.from .. ">" .. path.to, {
			from = "taxi" .. path.from,
			to = "taxi" .. path.to,
			mode = "flight",
			seconds = path.seconds,
			period = nil,
			faction = faction,
			class = from.class or to.class,
			estimated = path.estimated == true,
			points = points,
		})
	end
end

for index, portal in ipairs(ns.Portals) do
	if not portal.requires then
		addRide(index, {
			from = "portal" .. (index * 2 - 1),
			to = "portal" .. (index * 2),
			mode = "portal",
			seconds = portal.seconds,
			period = nil,
			faction = portal.faction,
			class = nil,
			estimated = false,
			-- A portal is a loading screen, not a line across the world.
			points = nil,
		})
	end
end

-- A pair the bake left out, or found no way through, is a pair a traveller cannot walk: the walk is absent
-- rather than a null cost. The dry cost is the one a route planner uses.
local walks, walked = {}, {}
for _, map in ipairs(sortedKeys(ns.Walks)) do
	for key, costs in pairs(ns.Walks[map]) do
		local a, b = key:match("^(%S+) (%S+)$")
		if byID[a] and byID[b] and costs[1] then
			walks[#walks + 1] = { a, b, costs[1], costs[3] or costs[1] }
			walked[a .. " " .. b] = true
		end
	end
end

-- Maps the site draws. Anywhere else is an interior the walking bake does not cover, and the addon costs two
-- fixed places there as the straight-line gap between their exact points, height included, and calls it
-- estimated (Routing/Planner.lua:56-59 computes Gap, :90 makes it a walk). It applies no other factor: a climb
-- counts yard for yard (tests/planner_spec.lua:205). The Deeprun Tram interior (369) is the only such map with
-- more than one place; tests/walk_sim.lua:65 records that it has no shipped nav map. The estimate is what lets
-- the tram be reached at all, and crossing the tunnel on foot still loses to the tram itself. Like the baked
-- walks, the figure is rounded to whole yards.
local CONTINENTS = { [0] = true, [1] = true, [2991] = true }
local function gap(a, b)
	local dz = a.z and b.z and a.z - b.z or 0
	return math.sqrt((a.exactX - b.exactX) ^ 2 + (a.exactY - b.exactY) ^ 2 + dz ^ 2)
end
local byMap = {}
for _, place in ipairs(places) do
	if not CONTINENTS[place.map] then
		byMap[place.map] = byMap[place.map] or {}
		table.insert(byMap[place.map], place)
	end
end
for _, map in ipairs(sortedKeys(byMap)) do
	local list = byMap[map]
	for i = 1, #list do
		for j = i + 1, #list do
			local a, b = list[i], list[j]
			local key = a.id < b.id and a.id .. " " .. b.id or b.id .. " " .. a.id
			if not walked[key] then
				local yards = round(gap(a, b))
				walks[#walks + 1] = { a.id, b.id, yards, yards, true }
			end
		end
	end
end

-- A place is offered only when it has an edge and both a way in from a drawn map and a way back to one. A
-- portal landing inside a city interior that nothing reaches is no origin a player can stand at.
local outgoing, incoming = {}, {}
local function link(from, to)
	outgoing[from] = outgoing[from] or {}
	table.insert(outgoing[from], to)
	incoming[to] = incoming[to] or {}
	table.insert(incoming[to], from)
end
local hasEdge = {}
for _, ride in ipairs(rides) do
	link(ride.from, ride.to)
	hasEdge[ride.from], hasEdge[ride.to] = true, true
end
for _, walk in ipairs(walks) do
	link(walk[1], walk[2])
	link(walk[2], walk[1])
	hasEdge[walk[1]], hasEdge[walk[2]] = true, true
end
local function reached(edges)
	local seen, queue = {}, {}
	for _, place in ipairs(places) do
		if CONTINENTS[place.map] then
			seen[place.id] = true
			queue[#queue + 1] = place.id
		end
	end
	local index = 1
	while index <= #queue do
		for _, to in ipairs(edges[queue[index]] or {}) do
			if not seen[to] then
				seen[to] = true
				queue[#queue + 1] = to
			end
		end
		index = index + 1
	end
	return seen
end
local reachableFrom = reached(outgoing)
local leadsBack = reached(incoming)
local used = {}
for _, place in ipairs(places) do
	if hasEdge[place.id] and reachableFrom[place.id] and leadsBack[place.id] then
		used[place.id] = true
	else
		io.stderr:write(("dropped %s (map %d): no way between it and a drawn map\n"):format(place.id, place.map))
	end
end
local keptRides = {}
for _, ride in ipairs(rides) do
	if used[ride.from] and used[ride.to] then
		keptRides[#keptRides + 1] = ride
	end
end
rides = keptRides

-- A portal end whose portal did not survive is just a spot on the ground: it is no portal place and no choice.
-- This runs before the names are settled, so the other Stormwind portal is then the only one and needs no
-- compass qualifier.
local portalRided = {}
for _, ride in ipairs(rides) do
	if ride.mode == "portal" then
		portalRided[ride.from], portalRided[ride.to] = true, true
	end
end
for _, place in ipairs(places) do
	if used[place.id] and place.kind == "portal" and not portalRided[place.id] then
		used[place.id] = nil
		io.stderr:write(("dropped %s (map %d): no portal ride uses it\n"):format(place.id, place.map))
	end
end

local keptWalks = {}
for _, walk in ipairs(walks) do
	if used[walk[1]] and used[walk[2]] then
		keptWalks[#keptWalks + 1] = walk
	end
end
walks = keptWalks

-- Walks index into places, so places sort first, and names are settled once the dropped places are gone so
-- only a real duplicate is told apart.
table.sort(places, function(a, b)
	if a.map ~= b.map then
		return a.map < b.map
	end
	if a.kind ~= b.kind then
		return a.kind < b.kind
	end
	return a.order < b.order
end)
local kept = {}
for _, place in ipairs(places) do
	if used[place.id] then
		kept[#kept + 1] = place
	end
end
places = kept
qualify(places)
local indexOf = {}
for index, place in ipairs(places) do
	indexOf[place.id] = index
end
for _, walk in ipairs(walks) do
	-- JSON arrays are zero-based, as the site's JavaScript reads them.
	walk[1], walk[2] = indexOf[walk[1]] - 1, indexOf[walk[2]] - 1
end
table.sort(walks, function(a, b)
	if a[1] ~= b[1] then
		return a[1] < b[1]
	end
	return a[2] < b[2]
end)
for _, ride in ipairs(rides) do
	assert(indexOf[ride.from] and indexOf[ride.to], "ride " .. ride.from .. " to " .. ride.to .. " has a place that was dropped")
end
table.sort(rides, function(a, b)
	local fa, fb = indexOf[a.from], indexOf[b.from]
	if fa ~= fb then
		return fa < fb
	end
	local ta, tb = indexOf[a.to], indexOf[b.to]
	if ta ~= tb then
		return ta < tb
	end
	if a.mode ~= b.mode then
		return a.mode < b.mode
	end
	if a.seconds ~= b.seconds then
		return a.seconds < b.seconds
	end
	return (a.period or 0) < (b.period or 0)
end)

local function number(value)
	if value == nil then
		return "null"
	end
	if value == math.floor(value) then
		return string.format("%d", value)
	end
	return (string.format("%.3f", value):gsub("0+$", ""):gsub("%.$", ""))
end
local function text(value)
	return '"' .. value:gsub('[%c"\\]', function(character)
		local escapes = { ['"'] = '\\"', ["\\"] = "\\\\", ["\n"] = "\\n", ["\r"] = "\\r", ["\t"] = "\\t" }
		return escapes[character] or string.format("\\u%04x", character:byte())
	end) .. '"'
end
local function numbers(values)
	local parts = {}
	for _, value in ipairs(values) do
		parts[#parts + 1] = number(value)
	end
	return "[" .. table.concat(parts, ", ") .. "]"
end

local lines = { "{", '  "places": [' }
for index, place in ipairs(places) do
	lines[#lines + 1] = table.concat({
		"    { ",
		'"id": ' .. text(place.id),
		', "map": ' .. number(place.map),
		', "x": ' .. number(place.x),
		', "y": ' .. number(place.y),
		', "name": ' .. text(place.name),
		', "kind": ' .. text(place.kind),
		', "faction": ' .. (place.faction and text(place.faction) or "null"),
		', "class": ' .. (place.class and text(place.class) or "null"),
		" }" .. (index < #places and "," or ""),
	})
end
lines[#lines + 1] = "  ],"
lines[#lines + 1] = '  "rides": ['
for index, ride in ipairs(rides) do
	lines[#lines + 1] = table.concat({
		"    { ",
		'"from": ' .. text(ride.from),
		', "to": ' .. text(ride.to),
		', "mode": ' .. text(ride.mode),
		', "seconds": ' .. number(ride.seconds),
		', "period": ' .. number(ride.period),
		', "faction": ' .. (ride.faction and text(ride.faction) or "null"),
		', "class": ' .. (ride.class and text(ride.class) or "null"),
		', "estimated": ' .. tostring(ride.estimated),
		', "points": ' .. (ride.points and numbers(ride.points) or "null"),
		" }" .. (index < #rides and "," or ""),
	})
end
lines[#lines + 1] = "  ],"
lines[#lines + 1] = '  "walks": ['
for index, walk in ipairs(walks) do
	local parts = { number(walk[1]), number(walk[2]), number(walk[3]), number(walk[4]) }
	if walk[5] then
		parts[5] = "true"
	end
	lines[#lines + 1] = "    [" .. table.concat(parts, ", ") .. "]" .. (index < #walks and "," or "")
end
lines[#lines + 1] = "  ]"
lines[#lines + 1] = "}"
local handle = assert(io.open(outDir .. "/travel.json", "wb"))
handle:write(table.concat(lines, "\n"), "\n")
handle:close()
print(("travel: %d places, %d rides, %d walks"):format(#places, #rides, #walks))
