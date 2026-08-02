#include <3ds.h>
#include <inttypes.h>
#include <stdio.h>

int main(int argc, char **argv)
{
    (void)argc;
    (void)argv;

    gfxInitDefault();
    consoleInit(GFX_BOTTOM, NULL);

    printf("\x1b[1;1HMegami Meguri Console ID\n\n");

    Result result = cfguInit();
    if (R_FAILED(result)) {
        printf("cfguInit failed: %08lX\n", (unsigned long)result);
    } else {
        u64 console_id = 0;
        result = CFGU_GenHashConsoleUnique(0x190A, &console_id);

        if (R_FAILED(result)) {
            printf("Read failed: %08lX\n", (unsigned long)result);
        } else {
            printf("Console ID:\n\n%016" PRIX64 "\n\n", console_id);

            FILE *output = fopen("sdmc:/megami-console-id.txt", "w");
            if (output != NULL) {
                fprintf(output, "%016" PRIX64 "\n", console_id);
                fclose(output);
                printf("Saved to:\n/megami-console-id.txt\n");
            } else {
                printf("Could not write the text file.\n");
            }
        }
        cfguExit();
    }

    printf("\nPress START to exit.");
    while (aptMainLoop()) {
        hidScanInput();
        if (hidKeysDown() & KEY_START) {
            break;
        }
        gfxFlushBuffers();
        gfxSwapBuffers();
        gspWaitForVBlank();
    }

    gfxExit();
    return 0;
}
