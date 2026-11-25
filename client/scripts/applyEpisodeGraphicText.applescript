on run argv
    if (count of argv) is less than 2 then error "Missing episode graphic text values."
    set placeholderText to item 1 of argv
    set targetText to item 2 of argv

    tell application "System Events"
        set premiereProcesses to every application process whose name starts with ¬
            "Adobe Premiere Pro"
        if (count of premiereProcesses) is 0 then error "Adobe Premiere Pro is not running."
        set premiereProcess to item 1 of premiereProcesses

        tell premiereProcess
            set frontmost to true
            try
                click menu item "Effect Controls" of menu "Window" of ¬
                    menu bar item "Window" of menu bar 1
            end try
        end tell
    end tell

    delay 0.6
    set sourceField to my findEditableText(premiereProcess, placeholderText)
    if sourceField is missing value then
        set sourceLabel to my findVisibleText(premiereProcess, placeholderText)
        if sourceLabel is not missing value then
            tell application "System Events"
                tell premiereProcess
                    try
                        perform action "AXPress" of sourceLabel
                    on error
                        try
                            click sourceLabel
                        end try
                    end try
                end tell
            end tell
            delay 0.4
            set sourceField to my findEditableText(premiereProcess, placeholderText)
        end if
    end if

    if sourceField is missing value then ¬
        error "Effect Controls did not expose an editable field containing " & placeholderText

    tell application "System Events"
        tell premiereProcess
            try
                set value of sourceField to targetText
            on error
                set focused of sourceField to true
                keystroke "a" using command down
                keystroke targetText
            end try
            delay 0.2
            key code 36 -- Return commits Premiere's text edit.
        end tell
    end tell

    delay 0.3
    set verifiedField to my findEditableText(premiereProcess, targetText)
    if verifiedField is missing value then ¬
        error "Premiere did not retain the Effect Controls text update: " & targetText

    return targetText
end run

on findEditableText(premiereProcess, searchText)
    tell application "System Events"
        tell premiereProcess
            set allElements to entire contents
            repeat with candidate in allElements
                try
                    set roleName to value of attribute "AXRole" of candidate
                    if roleName is "AXTextField" or roleName is "AXTextArea" then
                        set candidateValue to value of candidate as text
                        if candidateValue contains searchText then return candidate
                    end if
                end try
            end repeat
        end tell
    end tell
    return missing value
end findEditableText

on findVisibleText(premiereProcess, searchText)
    tell application "System Events"
        tell premiereProcess
            set allElements to entire contents
            repeat with candidate in allElements
                try
                    set candidateValue to value of candidate as text
                    if candidateValue contains searchText then return candidate
                end try
            end repeat
        end tell
    end tell
    return missing value
end findVisibleText
