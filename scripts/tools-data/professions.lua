-- Export profession recipe, fee and price facts for the tools site from SkillUp Forever's bundled data.
-- Usage: luajit scripts/tools-data/professions.lua <dir holding the addon checkouts> <ItemSparse.csv> <SpellCooldowns.csv> <Item.csv> <out dir> [SkillLineAbility.csv]
-- The addon's directory is <dir>/skillup-forever; its Data/*.lua are loaded the way the addon loads them,
-- as chunks called with (name, ns). ItemSparse is the pinned build's client table,
-- https://wago.tools/db2/ItemSparse/csv?build=1.60.1.71346 : Display_lang names every reagent and output,
-- and SellPrice is what a vendor pays for it. A SellPrice of 0 stays null; a missing row stays null. The
-- addon's own ItemSellPrices covers crafted outputs only, so the client table is the only source for reagent
-- sell values. Vendor buy prices still come from Data/Vendor.lua. OverallQualityID is the quality that colours
-- the item's name in game.
--
-- Item is the pinned build's table, https://wago.tools/db2/Item/csv?build=1.60.1.71346 : its class and
-- subclass say what an item is (7,9 a herb, 2,x a weapon), which picks the item's icon. An item without a row
-- exports null for class and quality.
--
-- SpellCooldowns is the pinned build's table,
-- https://wago.tools/db2/SpellCooldowns/csv?build=1.60.1.71346, or the nearest 1.60.1 build that has it.
-- A recipe whose spell recovers in an hour or more carries that recovery in whole seconds as cooldown, which
-- keeps a levelling route from planning crafts that can be made once a day; a spell absent from the table has
-- no long cooldown.
--
-- learn.kind follows the code that places a recipe: a trainer's fee (Data/Trainer.lua TrainerFees), else the
-- pattern or recipe scroll (Data/Recipes.lua RecipeScrolls), sold by a vendor when Data/Vendor.lua prices the
-- scroll and dropped when Data/Sources.lua names creatures or a world drop for it. A recipe that no trainer or
-- scroll teaches but whose client skill-line row says it comes with the profession is known. A scroll the
-- bundled data places nowhere is unknown, never a guess: who rewards it comes from Questie at runtime, which
-- this export does not have.
--
-- Skill points per craft: no recipe in the pinned build grants more than one. Every SkillLineAbility row has
-- NumSkillUps 0 or 1, so skillUps stays 1; the addon reads the live count from C_TradeSkillUI.GetRecipeInfo()
-- (Core/Live.lua) and carries 1 as its bundled default. The pinned table is read for that value anyway, so a
-- later build that grants more exports it.
local addonRoot, itemArg, cooldownArg, classArg, outDir, abilityArg = arg[1], arg[2], arg[3], arg[4], arg[5], arg[6]
assert(addonRoot and itemArg and cooldownArg and classArg and outDir, "usage: professions.lua <dir holding the addon checkouts> <ItemSparse.csv> <SpellCooldowns.csv> <Item.csv> <out dir> [SkillLineAbility.csv]")
addonRoot = addonRoot:gsub("/+$", "")
outDir = outDir:gsub("/+$", "")
local dataDir = addonRoot .. "/skillup-forever/Data"

local function exists(path)
	local file = io.open(path, "rb")
	if file then
		file:close()
		return true
	end
	return false
end

-- Generated data files are called the way the addon calls them: local _, ns = ...
local ns = {}
for _, name in ipairs({ "Recipes", "Thresholds", "Trainer", "Vendor", "Sources" }) do
	local path = dataDir .. "/" .. name .. ".lua"
	local file = assert(io.open(path, "rb"), "missing " .. path)
	local source = file:read("*a")
	file:close()
	assert(loadstring(source, "@" .. path))(name, ns)
end

local pinned
for line in io.lines(dataDir .. "/Thresholds.lua") do
	pinned = line:match("wow_classic_beta (%d+%.%d+%.%d+%.%d+)")
	if pinned then
		break
	end
end
assert(pinned, "Data/Thresholds.lua does not name its pinned build")

local function shellQuote(text)
	return "'" .. text:gsub("'", "'\\''") .. "'"
end

-- The pinned client table: names and vendor sell prices for every exported item.
assert(itemArg:match("%.csv$") and exists(itemArg), "missing ItemSparse.csv " .. itemArg)
local itemFile = itemArg

-- The pinned build's SkillLineAbility, cached by the addon's tools/gen_thresholds.py. It names the recipes
-- learned with a profession and each craft's skill points; without it no recipe can be called known.
local abilityFile = abilityArg
if not abilityFile then
	for _, candidate in ipairs({
		itemFile:gsub("[^/]+$", "") .. "SkillLineAbility-" .. pinned .. ".csv",
		addonRoot .. "/skillup-forever/tools/.cache/SkillLineAbility-" .. pinned .. ".csv",
	}) do
		if exists(candidate) then
			abilityFile = candidate
			break
		end
	end
end
assert(
	abilityFile and exists(abilityFile),
	"missing SkillLineAbility-" .. pinned .. ".csv; run the addon's tools/gen_thresholds.py or pass the cached table as the sixth argument"
)

local function csvFields(line)
	local fields, field, index, quoted = {}, {}, 1, false
	while index <= #line do
		local char = line:sub(index, index)
		if quoted then
			if char == '"' then
				if line:sub(index + 1, index + 1) == '"' then
					field[#field + 1] = '"'
					index = index + 1
				else
					quoted = false
				end
			else
				field[#field + 1] = char
			end
		elseif char == '"' then
			quoted = true
		elseif char == "," then
			fields[#fields + 1] = table.concat(field)
			field = {}
		else
			field[#field + 1] = char
		end
		index = index + 1
	end
	fields[#fields + 1] = table.concat(field)
	return fields
end

local function columns(path)
	local file = assert(io.open(path, "rb"), "missing " .. path)
	local header = file:read("*l") or ""
	file:close()
	header = header:gsub("^\239\187\191", ""):gsub("\r$", "")
	local index = {}
	for position, name in ipairs(csvFields(header)) do
		index[name] = position
	end
	return index
end

local itemColumns = columns(itemFile)
local itemIdColumn = assert(itemColumns.ID, "ItemSparse has no ID column")
local itemNameColumn = assert(itemColumns.Display_lang, "ItemSparse has no Display_lang column")
local itemSellColumn = assert(itemColumns.SellPrice, "ItemSparse has no SellPrice column")
local itemQualityColumn = assert(itemColumns.OverallQualityID, "ItemSparse has no OverallQualityID column")
local itemNames = {}
local itemSellPrices = {}
local itemQualities = {}
for line in io.lines(itemFile) do
	local fields = csvFields((line:gsub("\r$", "")))
	local id = tonumber(fields[itemIdColumn])
	if id then
		itemNames[id] = fields[itemNameColumn]
		itemSellPrices[id] = tonumber(fields[itemSellColumn])
		itemQualities[id] = tonumber(fields[itemQualityColumn])
	end
end

assert(exists(classArg), "missing " .. classArg .. "; download https://wago.tools/db2/Item/csv?build=" .. pinned)
local classColumns = columns(classArg)
local classIdColumn = assert(classColumns.ID, "Item has no ID column")
local classColumn = assert(classColumns.ClassID, "Item has no ClassID column")
local subclassColumn = assert(classColumns.SubclassID, "Item has no SubclassID column")
local itemClasses = {}
for line in io.lines(classArg) do
	local fields = csvFields((line:gsub("\r$", "")))
	local id = tonumber(fields[classIdColumn])
	if id then
		itemClasses[id] = { tonumber(fields[classColumn]), tonumber(fields[subclassColumn]) }
	end
end

local abilityColumns = columns(abilityFile)
local spellColumn = assert(abilityColumns.Spell, "SkillLineAbility has no Spell column")
local lineColumn = assert(abilityColumns.SkillLine, "SkillLineAbility has no SkillLine column")
local acquireColumn = assert(abilityColumns.AcquireMethod, "SkillLineAbility has no AcquireMethod column")
local pointsColumn = assert(abilityColumns.NumSkillUps, "SkillLineAbility has no NumSkillUps column")
local learnedWith = {}
local points = {}
for line in io.lines(abilityFile) do
	local fields = csvFields((line:gsub("\r$", "")))
	local spell, skillLine = tonumber(fields[spellColumn]), tonumber(fields[lineColumn])
	if spell and skillLine then
		learnedWith[spell] = learnedWith[spell] or {}
		learnedWith[spell][skillLine] = tonumber(fields[acquireColumn])
		points[spell] = points[spell] or {}
		points[spell][skillLine] = tonumber(fields[pointsColumn])
	end
end

-- Long crafts: the client's own recovery time, so a transmute or Mooncloth is not planned as a spammable step.
assert(
	exists(cooldownArg),
	"missing " .. cooldownArg .. "; download https://wago.tools/db2/SpellCooldowns/csv?build=" .. pinned
)
local cooldownColumns = columns(cooldownArg)
local cooldownSpellColumn = assert(cooldownColumns.SpellID, "SpellCooldowns has no SpellID column")
local cooldownCategoryColumn =
	assert(cooldownColumns.CategoryRecoveryTime, "SpellCooldowns has no CategoryRecoveryTime column")
local cooldownRecoveryColumn = assert(cooldownColumns.RecoveryTime, "SpellCooldowns has no RecoveryTime column")
local cooldownMilliseconds = {}
for line in io.lines(cooldownArg) do
	local fields = csvFields((line:gsub("\r$", "")))
	local spell = tonumber(fields[cooldownSpellColumn])
	if spell then
		local category = tonumber(fields[cooldownCategoryColumn]) or 0
		local recovery = tonumber(fields[cooldownRecoveryColumn]) or 0
		cooldownMilliseconds[spell] = math.max(cooldownMilliseconds[spell] or 0, category, recovery)
	end
end

local function cooldownOf(recipeID)
	local milliseconds = cooldownMilliseconds[recipeID]
	if not milliseconds or milliseconds < 3600000 then
		return nil
	end
	return math.floor(milliseconds / 1000 + 0.5)
end

-- Recipe names as the addon spells them; a name two recipes share is left out, as its generator does.
local recipeNames = {}
for _, entries in pairs(ns.RecipeNames or {}) do
	for name, spell in pairs(entries) do
		if type(spell) == "number" then
			if recipeNames[spell] and recipeNames[spell] ~= name then
				recipeNames[spell] = false
			else
				recipeNames[spell] = name
			end
		end
	end
end
local commentNames = {}
for line in io.lines(dataDir .. "/Thresholds.lua") do
	local id, name = line:match("^%s*%[(%d+)%] = {[^}]*},%s*%-%-%s*(.+)$")
	if id and name ~= "SpellName unavailable" then
		commentNames[tonumber(id)] = name
	end
end

local RANK_SPAN = 75
local GATHERING = { [182] = true, [356] = true, [393] = true }

-- The rank ladder above Apprentice: a quest wins, then a book, then a trainer's own rank, and it stops at the
-- first missing cap.
local function ranksOf(skillLine)
	local byCap = {}
	for _, row in ipairs(ns.RankQuests[skillLine] or {}) do
		local cap, skill, level = row[1], row[3], row[4]
		local held = byCap[cap]
		if held and (held.fee ~= 0 or held.skill ~= skill or held.level ~= level) then
			error(string.format("skill line %d cap %d differs by side and cannot be one row", skillLine, cap))
		end
		byCap[cap] = held or { cap = cap, fee = 0, skill = skill, level = level }
	end
	for _, row in ipairs(ns.RankBooks[skillLine] or {}) do
		local cap, book, price, skill, level = row[1], row[2], row[3], row[4], row[5]
		byCap[cap] = byCap[cap] or { cap = cap, fee = ns.VendorPrices[book] or price, skill = skill, level = level }
	end
	for _, row in ipairs(ns.TrainerRanks[skillLine] or {}) do
		byCap[row[1]] = byCap[row[1]] or { cap = row[1], fee = row[2], skill = row[3], level = row[4] }
	end
	local ranks, cap = {}, RANK_SPAN
	while byCap[cap + RANK_SPAN] do
		cap = cap + RANK_SPAN
		local rank = byCap[cap]
		ranks[#ranks + 1] = { cap = rank.cap, fee = rank.fee, skill = rank.skill, level = rank.level }
	end
	return ranks, cap
end

local function learnOf(recipeID, skillLine)
	local training = ns.TrainerFees[recipeID]
	if training then
		return { kind = "trainer", fee = training[1], skill = training[2] }
	end
	local scroll = ns.RecipeScrolls[recipeID]
	if scroll then
		local item, skill = scroll[1], scroll[2]
		if ns.VendorPrices[item] then
			return { kind = "vendor", fee = ns.VendorPrices[item], skill = skill }
		end
		if ns.ScrollDrops[item] or ns.WorldDrops[item] then
			return { kind = "drop", fee = nil, skill = skill }
		end
		return { kind = "unknown", fee = nil, skill = skill }
	end
	local taught = learnedWith[recipeID]
	if taught and taught[skillLine] == 1 then
		return { kind = "known", fee = nil, skill = 0 }
	end
	return { kind = "unknown", fee = nil, skill = nil }
end

local function skillUpsOf(recipeID, skillLine)
	local byLine = points[recipeID]
	return math.max((byLine and byLine[skillLine]) or 1, 1)
end

local function itemName(itemID)
	local name = itemNames[itemID]
	if name and name ~= "" then
		return name
	end
	return "Unknown item " .. itemID
end

-- What a vendor pays for it. A real price of 0 buys nothing, so it stays null as missing data does.
local function itemSellPrice(itemID)
	local copper = itemSellPrices[itemID]
	if not copper or copper <= 0 then
		return nil
	end
	return copper
end

local professionName = {}
for name, skillLine in pairs(ns.ProfessionSkillLines) do
	professionName[skillLine] = name
end

local professions = {}
for skillLine, name in pairs(professionName) do
	if not GATHERING[skillLine] then
		local ranks, ceiling = ranksOf(skillLine)
		if ceiling >= 300 then
			local recipes = {}
			for recipeID, recipe in pairs(ns.RecipeData) do
				-- A recipe the game retired is in no Data file, so a missing Thresholds row keeps it out.
				if recipe.skillLine == skillLine and ns.Thresholds[recipeID] and #recipe.reagents > 0 then
					local thresholds = ns.Thresholds[recipeID]
					local reagents = {}
					for _, reagent in ipairs(recipe.reagents) do
						reagents[#reagents + 1] = { reagent.itemID, reagent.quantity }
					end
					local output = recipe.output and { recipe.output.itemID, recipe.output.quantity } or nil
					recipes[#recipes + 1] = {
						id = recipeID,
						name = recipeNames[recipeID] or commentNames[recipeID] or ("Unknown recipe " .. recipeID),
						thresholds = { thresholds[1], thresholds[2], thresholds[3], thresholds[4] },
						reagents = reagents,
						output = output,
						skillUps = skillUpsOf(recipeID, skillLine),
						cooldown = cooldownOf(recipeID),
						learn = learnOf(recipeID, skillLine),
					}
				end
			end
			if #recipes > 0 then
				table.sort(recipes, function(a, b)
					return a.id < b.id
				end)
				professions[#professions + 1] = {
					id = skillLine,
					name = name,
					slug = name:lower():gsub("[^%w]+", "-"):gsub("^%-", ""):gsub("%-$", ""),
					ranks = ranks,
					recipes = recipes,
				}
			end
		end
	end
end
table.sort(professions, function(a, b)
	return a.id < b.id
end)

local buffer = {}
local function put(text)
	buffer[#buffer + 1] = text
end

local function quote(text)
	put('"')
	put(
		(
			text:gsub('[%z\1-\31\\"]', function(char)
				if char == '"' then
					return '\\"'
				elseif char == "\\" then
					return "\\\\"
				elseif char == "\n" then
					return "\\n"
				elseif char == "\r" then
					return "\\r"
				elseif char == "\t" then
					return "\\t"
				end
				return string.format("\\u%04x", char:byte())
			end)
		)
	)
	put('"')
end

local function number(value)
	if value ~= math.floor(value) then
		put(string.format("%.14g", value))
	else
		put(string.format("%d", value))
	end
end

local function optionalNumber(value)
	if value == nil then
		put("null")
	else
		number(value)
	end
end

assert(os.execute("mkdir -p " .. shellQuote(outDir)) == 0, "cannot create " .. outDir)

local function writeFile(name, text)
	local file = assert(io.open(outDir .. "/" .. name, "wb"))
	file:write(text)
	file:close()
end

-- The index: one row per profession, in skill-line order.
buffer = {}
put('{"professions":[')
for index, profession in ipairs(professions) do
	if index > 1 then
		put(",")
	end
	put('{"id":')
	number(profession.id)
	put(',"name":')
	quote(profession.name)
	put(',"slug":')
	quote(profession.slug)
	put(',"recipes":')
	number(#profession.recipes)
	put(',"ranks":[')
	for rankIndex, rank in ipairs(profession.ranks) do
		if rankIndex > 1 then
			put(",")
		end
		put('{"cap":')
		number(rank.cap)
		put(',"fee":')
		number(rank.fee)
		put(',"skill":')
		number(rank.skill)
		put(',"level":')
		number(rank.level)
		put("}")
	end
	put("]}")
end
put("]}\n")
writeFile("professions.json", table.concat(buffer))

-- One file per profession: its recipes in skill-line order, then every item a recipe names.
for _, profession in ipairs(professions) do
	buffer = {}
	put('{"recipes":[')
	for index, recipe in ipairs(profession.recipes) do
		if index > 1 then
			put(",")
		end
		put('{"id":')
		number(recipe.id)
		put(',"name":')
		quote(recipe.name)
		put(',"thresholds":[')
		for thresholdIndex = 1, 4 do
			if thresholdIndex > 1 then
				put(",")
			end
			number(recipe.thresholds[thresholdIndex])
		end
		put('],"reagents":[')
		for reagentIndex, reagent in ipairs(recipe.reagents) do
			if reagentIndex > 1 then
				put(",")
			end
			put("[")
			number(reagent[1])
			put(",")
			number(reagent[2])
			put("]")
		end
		put('],"output":')
		if recipe.output then
			put("[")
			number(recipe.output[1])
			put(",")
			number(recipe.output[2])
			put("]")
		else
			put("null")
		end
		put(',"skillUps":')
		number(recipe.skillUps)
		if recipe.cooldown then
			put(',"cooldown":')
			number(recipe.cooldown)
		end
		put(',"learn":{"kind":')
		quote(recipe.learn.kind)
		put(',"fee":')
		optionalNumber(recipe.learn.fee)
		put(',"skill":')
		optionalNumber(recipe.learn.skill)
		put("}}")
	end
	put('],"items":{')
	local wanted = {}
	for _, recipe in ipairs(profession.recipes) do
		for _, reagent in ipairs(recipe.reagents) do
			wanted[reagent[1]] = true
		end
		if recipe.output then
			wanted[recipe.output[1]] = true
		end
	end
	local itemIDs = {}
	for itemID in pairs(wanted) do
		itemIDs[#itemIDs + 1] = itemID
	end
	table.sort(itemIDs)
	for index, itemID in ipairs(itemIDs) do
		if index > 1 then
			put(",")
		end
		put('"')
		put(tostring(itemID))
		put('":{"name":')
		quote(itemName(itemID))
		put(',"vendor":')
		optionalNumber(ns.VendorPrices[itemID])
		put(',"sell":')
		optionalNumber(itemSellPrice(itemID))
		put(',"class":')
		local class = itemClasses[itemID]
		if class then
			put("[")
			number(class[1])
			put(",")
			number(class[2])
			put("]")
		else
			put("null")
		end
		put(',"quality":')
		optionalNumber(itemQualities[itemID])
		put("}")
	end
	put("}}\n")
	writeFile("profession-" .. profession.slug .. ".json", table.concat(buffer))
end
