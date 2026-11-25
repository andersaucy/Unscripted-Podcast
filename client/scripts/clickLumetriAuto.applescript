on run argv
    if (count of argv) is greater than or equal to 2 then
        set clickX to item 1 of argv as integer
        set clickY to item 2 of argv as integer
        tell application "System Events"
            set premiereProcesses to every application process whose name starts with ¬
                "Adobe Premiere Pro"
            if (count of premiereProcesses) is 0 then ¬
                error "Adobe Premiere Pro is not running."
            tell item 1 of premiereProcesses
                set frontmost to true
                click at {clickX, clickY}
            end tell
        end tell
        delay 0.6
        return "auto-clicked"
    end if

    set currentStep to "open the Lumetri Color panel"
    tell application "System Events"
        set premiereProcesses to every application process whose name starts with ¬
            "Adobe Premiere Pro"
        if (count of premiereProcesses) is 0 then error "Adobe Premiere Pro is not running."
        set premiereProcess to item 1 of premiereProcesses

        tell premiereProcess
            set frontmost to true
            try
                -- Premiere 26 exposes its docked workspace directly beneath
                -- the application process, not as a conventional AXWindow.
                set searchRoot to premiereProcess
                set visibleAuto to my findNamedElement(searchRoot, "Auto", true, true)
                set visibleBasic to my findNamedElement(searchRoot, ¬
                    "Basic Correction", false, false)
                if visibleAuto is missing value and visibleBasic is missing value then
                    set windowMenu to menu "Window" of ¬
                        menu bar item "Window" of menu bar 1
                    if not (exists menu item "Lumetri Color" of windowMenu) then ¬
                        error "Window > Lumetri Color is unavailable."
                    click menu item "Lumetri Color" of windowMenu
                    delay 1.0
                end if

                set currentStep to "find Lumetri Basic Correction"
                set autoButton to my findNamedElement(searchRoot, "Auto", true, true)
                if autoButton is missing value then
                    set basicCorrection to my findNamedElement(searchRoot, ¬
                        "Basic Correction", false, false)
                    if basicCorrection is missing value then
                        set lumetriHeading to my findNamedElement(searchRoot, ¬
                            "Lumetri Color", false, false)
                        if lumetriHeading is not missing value then
                            my pressElement(lumetriHeading)
                            delay 0.4
                        end if
                        set basicCorrection to my findNamedElement(searchRoot, ¬
                            "Basic Correction", false, false)
                    end if
                    if basicCorrection is missing value then
                        set diagnosticText to my diagnosticSummary(searchRoot)
                        error "Lumetri Color > Basic Correction was not accessible. " & ¬
                            diagnosticText
                    end if
                    my pressElement(basicCorrection)
                    delay 0.5
                    set autoButton to my findNamedElement(searchRoot, "Auto", true, true)
                end if

                if autoButton is missing value then
                    set diagnosticText to my diagnosticSummary(searchRoot)
                    error "The Basic Correction Auto button was not accessible. " & ¬
                        diagnosticText
                end if
                set currentStep to "read the Lumetri Auto button position"
                set buttonPosition to position of autoButton
                set buttonSize to size of autoButton
                set centerX to (item 1 of buttonPosition) + ¬
                    ((item 1 of buttonSize) div 2)
                set centerY to (item 2 of buttonPosition) + ¬
                    ((item 2 of buttonSize) div 2)
                return (centerX as text) & "," & (centerY as text)
            on error errorMessage number errorNumber
                if errorMessage is "" then set errorMessage to ¬
                    "Premiere returned accessibility error " & errorNumber
                error "Failed to " & currentStep & ": " & errorMessage number errorNumber
            end try
        end tell
    end tell
    return ""
end run

on findNamedElement(rootElement, targetText, requireExact, requireButton)
    tell application "System Events"
        set candidates to {}
        try
            set candidates to entire contents of rootElement
        end try
        repeat with candidate in candidates
            try
                set roleName to role of candidate as text
                if requireButton is false or roleName is "AXButton" then
                    set labels to {}
                    try
                        set end of labels to name of candidate as text
                    end try
                    try
                        set end of labels to description of candidate as text
                    end try
                    try
                        set end of labels to value of candidate as text
                    end try
                    repeat with labelText in labels
                        if requireExact then
                            if labelText is targetText then return candidate
                        else
                            if labelText contains targetText then return candidate
                        end if
                    end repeat
                end if
            end try
        end repeat
    end tell
    return missing value
end findNamedElement

on pressElement(targetElement)
    tell application "System Events"
        try
            -- A direct AXPress can remain blocked while Lumetri processes Auto,
            -- even after Premiere visibly accepts it. A normal accessibility
            -- click returns immediately and lets the panel continue to the
            -- next clip.
            click targetElement
            return
        end try
        try
            perform action "AXPress" of targetElement
            return
        end try
        try
            perform action "AXPress" of parent of targetElement
            return
        end try
    end tell
    error "The requested control could not be pressed."
end pressElement

on diagnosticSummary(rootElement)
    set labelsFound to {}
    tell application "System Events"
        set candidates to {}
        try
            set candidates to entire contents of rootElement
        end try
        repeat with candidate in candidates
            if (count of labelsFound) is greater than or equal to 30 then exit repeat
            try
                set roleName to role of candidate as text
                if roleName is "AXButton" or roleName is "AXDisclosureTriangle" or ¬
                        roleName is "AXCheckBox" then
                    set labelText to ""
                    try
                        set labelText to name of candidate as text
                    end try
                    if labelText is "" then
                        try
                            set labelText to description of candidate as text
                        end try
                    end if
                    if labelText is not "" then set end of labelsFound to ¬
                        roleName & ":" & labelText
                end if
            end try
        end repeat
    end tell
    if (count of labelsFound) is 0 then return "No labeled controls were exposed."
    set AppleScript's text item delimiters to " | "
    set summaryText to labelsFound as text
    set AppleScript's text item delimiters to ""
    return "Visible controls: " & summaryText
end diagnosticSummary
