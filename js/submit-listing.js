document.addEventListener("DOMContentLoaded", function () {

    const submissionType = document.getElementById("submissionType");
    const categorySelect = document.getElementById("categorySelect");
    const packageLength = document.getElementById("packageLength");
    const startDate = document.getElementById("startDate");
    const endDate = document.getElementById("endDate");
    const submissionForm = document.getElementById("submissionForm");

    const MAX_SOURCE_IMAGE_BYTES = 10 * 1024 * 1024;
    const OUTPUT_IMAGE_WIDTH = 1254;
    const OUTPUT_IMAGE_HEIGHT = 1254;
    const IMAGE_BUILD_MARKER = "square-fit-v5-20261207";
    const MIN_SOURCE_IMAGE_SIZE = 600;

    // Average color around the outside edge of a picture (white if the edge is see-through).
    function getEdgeColor(bitmap) {
        try {
            const sample = document.createElement("canvas");
            sample.width = 40;
            sample.height = 40;
            const sampleContext = sample.getContext("2d");
            sampleContext.drawImage(bitmap, 0, 0, 40, 40);
            const pixels = sampleContext.getImageData(0, 0, 40, 40).data;
            let red = 0, green = 0, blue = 0, alpha = 0, count = 0;

            for (let y = 0; y < 40; y++) {
                for (let x = 0; x < 40; x++) {
                    if (x > 1 && x < 38 && y > 1 && y < 38) continue;
                    const i = (y * 40 + x) * 4;
                    red += pixels[i];
                    green += pixels[i + 1];
                    blue += pixels[i + 2];
                    alpha += pixels[i + 3];
                    count++;
                }
            }

            if (alpha / count < 200) {
                return "#ffffff";
            }

            return "rgb(" + Math.round(red / count) + "," + Math.round(green / count) + "," + Math.round(blue / count) + ")";
        } catch (error) {
            return "#ffffff";
        }
    }

    async function prepareSubmissionImage(file, keepShape) {
        if (!file || file.size === 0) {
            return null;
        }

        const allowedTypes = ["image/png", "image/jpeg", "image/webp"];

        if (!allowedTypes.includes(file.type)) {
            throw new Error("Please choose a PNG, JPG, JPEG, or WEBP image.");
        }

        if (file.size > MAX_SOURCE_IMAGE_BYTES) {
            throw new Error("The selected image must be smaller than 10 MB.");
        }

        const bitmap = await createImageBitmap(file, {
            imageOrientation: "from-image"
        });

        // Too-small pictures get blurry when blown up, so refuse them.
        if (Math.max(bitmap.width, bitmap.height) < MIN_SOURCE_IMAGE_SIZE) {
            const smallSize = bitmap.width + " x " + bitmap.height;
            bitmap.close();
            throw new Error("This picture is too small (" + smallSize + " pixels) and will look blurry on the site. Please choose a bigger, clearer picture (at least " + MIN_SOURCE_IMAGE_SIZE + " pixels wide).");
        }
        const canvas = document.createElement("canvas");
        canvas.width = OUTPUT_IMAGE_WIDTH;
        canvas.height = OUTPUT_IMAGE_HEIGHT;

        // Event, deal and job flyers keep their own shape (most are 8.5 x 11 paper size)
        // instead of being cropped to a square. Fit inside 1275 x 1650.
        if (keepShape) {
            const fit = Math.min(1275 / bitmap.width, 1650 / bitmap.height, 1);
            canvas.width = Math.max(1, Math.round(bitmap.width * fit));
            canvas.height = Math.max(1, Math.round(bitmap.height * fit));
        }

        const context = canvas.getContext("2d");
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = "high";

        if (keepShape) {
            context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        } else {
            // Logos and business pictures: fit the WHOLE picture inside the square
            // (nothing cut off, nothing stretched) on a background that matches
            // the picture's own edge color.
            context.fillStyle = getEdgeColor(bitmap);
            context.fillRect(0, 0, canvas.width, canvas.height);

            const padding = 0.06;
            const boxWidth = canvas.width * (1 - padding * 2);
            const boxHeight = canvas.height * (1 - padding * 2);
            const scale = Math.min(boxWidth / bitmap.width, boxHeight / bitmap.height);
            const drawWidth = Math.round(bitmap.width * scale);
            const drawHeight = Math.round(bitmap.height * scale);

            context.drawImage(
                bitmap,
                Math.round((canvas.width - drawWidth) / 2),
                Math.round((canvas.height - drawHeight) / 2),
                drawWidth,
                drawHeight
            );
        }

        const sourceDimensions = bitmap.width + "x" + bitmap.height;
        bitmap.close();

        function canvasToBlob(type, quality) {
            return new Promise(function (resolve, reject) {
                canvas.toBlob(function (result) {
                    if (result) {
                        resolve(result);
                    } else {
                        reject(new Error("The image could not be prepared."));
                    }
                }, type, quality);
            });
        }

        let blob = await canvasToBlob("image/webp", 0.92);

        // Stay under the 2 MB upload limit.
        if (blob.type === "image/webp" && blob.size > 1900000) {
            blob = await canvasToBlob("image/webp", 0.84);
        }

        // Some browsers (mostly older iPhones/iPads) can't make WEBP and
        // quietly hand back a huge PNG instead. Use a normal JPG in that case
        // so the picture stays well under the 2 MB limit.
        if (blob.type !== "image/webp") {
            blob = await canvasToBlob("image/jpeg", 0.9);

            if (blob.size > 1900000) {
                blob = await canvasToBlob("image/jpeg", 0.8);
            }
        }

        const dataUrl = await new Promise(function (resolve, reject) {
            const reader = new FileReader();
            reader.onload = function () { resolve(reader.result); };
            reader.onerror = function () { reject(new Error("The image could not be read.")); };
            reader.readAsDataURL(blob);
        });

        const verificationBitmap = await createImageBitmap(blob);
        const outputDimensions = verificationBitmap.width + "x" + verificationBitmap.height;
        verificationBitmap.close();

        if (outputDimensions !== canvas.width + "x" + canvas.height) {
            throw new Error("Prepared image dimensions are " + outputDimensions + ", not " + canvas.width + "x" + canvas.height + ".");
        }

        return {
            name: String(file.name || "listing-image").replace(/[^a-zA-Z0-9._-]/g, "-"),
            type: blob.type,
            dataUrl: dataUrl,
            buildMarker: IMAGE_BUILD_MARKER,
            sourceDimensions: sourceDimensions,
            outputDimensions: outputDimensions
        };
    }

    const businessCategories = `
        <option value="">Select Category</option>
        <option>Agriculture & Farm Services</option>
        <option>Animals & Pet Services</option>
        <option>Automotive Repair</option>
        <option>Automotive Services</option>
        <option>Catering & Event Services</option>
        <option>Churches</option>
        <option>Clothing & Apparel</option>
        <option>Coffee Shops</option>
        <option>Construction</option>
        <option>Custom Crafts & Fabrication</option>
        <option>Education & Training</option>
        <option>Electrical Services</option>
        <option>Entertainment</option>
        <option>Financial Services</option>
        <option>Fitness</option>
        <option>Food & Dining</option>
        <option>Government & Community</option>
        <option>Gravel, Rock & Fill Dirt</option>
        <option>Handyman Services</option>
        <option>Health & Beauty</option>
        <option>Heating & Cooling (HVAC)</option>
        <option>Home Improvement</option>
        <option>Insurance</option>
        <option>IT & Computer Repair</option>
        <option>Land Clearing & Tractor Services</option>
        <option>Landscaping</option>
        <option>Legal Services</option>
        <option>Locksmithing</option>
        <option>Lodging & Travel</option>
        <option>Medical & Dental</option>
        <option>Mobile Home Sales & Services</option>
        <option>Moving & Hauling</option>
        <option>Photography & Media</option>
        <option>Pools & Outdoor Living</option>
        <option>Professional Services</option>
        <option>Real Estate & Title Services</option>
        <option>Salon / Barber / Nail Services</option>
        <option>Shopping</option>
        <option>Signs, Printing & Wraps</option>
        <option>Tattoo & Piercing</option>
        <option>Towing & Recovery</option>
        <option>Travel Agents</option>
        <option>Weddings & Parties</option>
        <option>Welding & Fabrication</option>
        <option>Other</option>
    `;

    const eventCategories = `
        <option value="">Select Event Type</option>
        <option>Church Event</option>
        <option>Community Gathering</option>
        <option>Event Promotion</option>
        <option>Festival</option>
        <option>Fundraiser</option>
        <option>Live Music</option>
        <option>Car Show</option>
        <option>Food Event</option>
        <option>Market / Vendor Event</option>
        <option>Kids & Family Event</option>
        <option>Holiday Event</option>
        <option>Sports Event</option>
        <option>Grand Opening</option>
        <option>Class / Workshop</option>
        <option>Other Event</option>
    `;

    function updateCategoryOptions() {

        if (!submissionType || !categorySelect) {
            return;
        }

        if (submissionType.value === "event") {
            categorySelect.innerHTML = eventCategories;
        } else {
            categorySelect.innerHTML = businessCategories;
        }
    }

    function updatePackageOptions() {

        if (!submissionType || !packageLength) {
            return;
        }

        let options = [];

        switch (submissionType.value) {

            case "business":
                options = [
                    { value: "30", text: "Monthly" },
                    { value: "90", text: "Quarterly" },
                    { value: "365", text: "Yearly" }
                ];
                break;

            case "featured-business":
            case "featured":
                options = [
                    { value: "30", text: "Monthly" },
                    { value: "90", text: "Quarterly" },
                    { value: "365", text: "Yearly" }
                ];
                break;

            case "coupon":
            case "coupons":
            case "deal":
            case "deals":
                options = [
                    { value: "1", text: "1 Week" },
                    { value: "2", text: "2 Weeks" },
                    { value: "3", text: "3 Weeks" },
                    { value: "4", text: "4 Weeks" },
                    { value: "5", text: "5 Weeks" },
                    { value: "6", text: "6 Weeks" },
                    { value: "7", text: "7 Weeks" },
                    { value: "8", text: "8 Weeks" }
                ];
                break;

            case "event":
            case "community-event":
            case "communityEvent":
                options = [
                    { value: "1", text: "Single Event" }
                ];
                break;

            case "hiring":
            case "job":
            case "jobs":
                options = [
                    { value: "30", text: "Monthly" },
                    { value: "90", text: "Quarterly" }
                ];
                break;

            case "sponsor":
                options = [
                    { value: "30", text: "Monthly" },
                    { value: "90", text: "Quarterly" },
                    { value: "365", text: "Yearly" }
                ];
                break;

            default:
                options = [
                    { value: "", text: "Select Duration" }
                ];
        }

        packageLength.innerHTML = "";

        options.forEach(function (option) {
            const opt = document.createElement("option");
            opt.value = option.value;
            opt.textContent = option.text;
            packageLength.appendChild(opt);
        });

        updatePricingSummary();
        updateEndDate();
    }

    function updatePricingSummary() {

        const pricingDetails = document.getElementById("pricingDetails");
        const pricingTotal = document.getElementById("pricingTotal");

        if (!submissionType || !packageLength || !pricingDetails || !pricingTotal) {
            return;
        }

        const type = submissionType.value;
        const duration = parseInt(packageLength.value || 0, 10);

        let total = 0;
        let details = "Select a listing type";

        if (type === "business") {
            if (duration === 30) {
                total = 15;
                details = "Business Listing - Monthly";
            } else if (duration === 90) {
                total = 40;
                details = "Business Listing - Quarterly";
            } else if (duration === 365) {
                total = 149;
                details = "Business Listing - Yearly";
            }
        }

        if (type === "featured-business" || type === "featured") {
            if (duration === 30) {
                total = 25;
                details = "Featured Business - Monthly";
            } else if (duration === 90) {
                total = 75;
                details = "Featured Business - Quarterly";
            } else if (duration === 365) {
                total = 249;
                details = "Featured Business - Yearly";
            }
        }

        if (type === "coupon" || type === "coupons" || type === "deal" || type === "deals") {
            total = duration * 10;
            details = "Coupon Listing - " + duration + " Week(s)";
        }

        if (type === "hiring" || type === "job" || type === "jobs") {
            if (duration === 30) {
                total = 15;
                details = "Hiring Listing - Monthly";
            } else if (duration === 90) {
                total = 40;
                details = "Hiring Listing - Quarterly";
            }
        }

        if (type === "event" || type === "community-event" || type === "communityEvent") {
            total = 10;
            details = "Community Event Listing";
        }

        if (type === "sponsor") {
            if (duration === 30) {
                total = 30;
                details = "Sponsor Ad - Monthly";
            } else if (duration === 90) {
                total = 80;
                details = "Sponsor Ad - Quarterly";
            } else if (duration === 365) {
                total = 299;
                details = "Sponsor Ad - Yearly";
            }
        }

        pricingDetails.textContent = details;
        pricingTotal.textContent = "Total: $" + total;
    }

    function toggleDealFields() {

        const dealCodeLabel = document.getElementById("dealCodeLabel");
        const dealCodeField = document.getElementById("dealCodeField");

        const dealValueLabel = document.getElementById("dealValueLabel");
        const dealValueField = document.getElementById("dealValueField");

        const dealLinkLabel = document.getElementById("dealLinkLabel");
        const dealLinkField = document.getElementById("dealLinkField");

        if (
            !submissionType ||
            !dealCodeLabel ||
            !dealCodeField ||
            !dealValueLabel ||
            !dealValueField ||
            !dealLinkLabel ||
            !dealLinkField
        ) {
            return;
        }

        const showDeals =
            submissionType.value === "coupon" ||
            submissionType.value === "deal" ||
            submissionType.value === "coupons" ||
            submissionType.value === "deals";

        dealCodeLabel.style.display = showDeals ? "block" : "none";
        dealCodeField.style.display = showDeals ? "block" : "none";

        dealValueLabel.style.display = showDeals ? "block" : "none";
        dealValueField.style.display = showDeals ? "block" : "none";

        dealLinkLabel.style.display = showDeals ? "block" : "none";
        dealLinkField.style.display = showDeals ? "block" : "none";

        const eventTimeLabel = document.getElementById("eventTimeLabel");
        const eventTimeField = document.getElementById("eventTimeField");
        const showEventTime = submissionType.value === "event";

        if (eventTimeLabel && eventTimeField) {
            eventTimeLabel.style.display = showEventTime ? "block" : "none";
            eventTimeField.style.display = showEventTime ? "block" : "none";
        }
    }


    function toggleEventAddressField() {

        const eventAddressLabel = document.getElementById("eventAddressLabel");
        const eventAddressField = document.getElementById("eventAddressField");

        if (!submissionType || !eventAddressLabel || !eventAddressField) {
            return;
        }

        const showEventAddress =
            submissionType.value === "event" ||
            submissionType.value === "community-event" ||
            submissionType.value === "communityEvent";

        eventAddressLabel.style.display = showEventAddress ? "block" : "none";
        eventAddressField.style.display = showEventAddress ? "block" : "none";

        if (!showEventAddress) {
            eventAddressField.value = "";
        }
    }

    function updateEndDate() {

        if (!packageLength || !startDate || !endDate) {
            return;
        }

        const amount = parseInt(packageLength.value || 0, 10);
        const start = startDate.value;

        if (!amount || !start) {
            endDate.value = "";
            return;
        }

        const type = submissionType ? submissionType.value : "";
        let days;

        if (
            type === "coupon" ||
            type === "coupons" ||
            type === "deal" ||
            type === "deals"
        ) {
            days = amount * 7;
        }

        else if (
            type === "event" ||
            type === "community-event" ||
            type === "communityEvent"
        ) {
            endDate.value = start;
            return;
        }

        else {
            days = amount;
        }

        const date = new Date(start + "T00:00:00");
        date.setDate(date.getDate() + days);

        const yyyy = date.getFullYear();
        const mm = String(date.getMonth() + 1).padStart(2, "0");
        const dd = String(date.getDate()).padStart(2, "0");

        endDate.value = `${yyyy}-${mm}-${dd}`;
    }
     
  if (submissionType) {

    submissionType.addEventListener("change", function () {
        updateCategoryOptions();
        toggleDealFields();
        updatePackageOptions();
        toggleEventAddressField();
    });
}

    if (packageLength) {
        packageLength.addEventListener("change", function () {
            updatePricingSummary();
            updateEndDate();
        });
    }

    if (startDate) {
        startDate.addEventListener("change", updateEndDate);
    }

    // Show the business exactly how their picture will look before they submit.
    const previewInput = submissionForm
        ? submissionForm.querySelector('input[name="graphicUpload"]')
        : null;

    if (previewInput) {
        const previewBox = document.createElement("div");
        previewBox.className = "image-preview-box";
        previewBox.style.margin = "10px 0";
        previewInput.insertAdjacentElement("afterend", previewBox);

        previewInput.addEventListener("change", async function () {
            previewBox.innerHTML = "";
            const chosenFile = previewInput.files ? previewInput.files[0] : null;

            if (!chosenFile) {
                return;
            }

            try {
                const currentType = submissionType ? submissionType.value : "";
                const prepared = await prepareSubmissionImage(
                    chosenFile,
                    ["event", "coupon", "hiring"].includes(currentType)
                );

                previewBox.innerHTML =
                    '<p style="margin:0 0 6px;font-weight:bold;">This is how your picture will look on the site:</p>' +
                    '<img src="' + prepared.dataUrl + '" alt="Picture preview" style="max-width:260px;width:100%;border-radius:8px;border:1px solid #555;">' +
                    '<p style="margin:6px 0 0;font-size:13px;opacity:.8;">Not clear or not right? Choose a better picture before you submit.</p>';
            } catch (error) {
                previewInput.value = "";
                previewBox.innerHTML =
                    '<p style="margin:0;color:#ff6b6b;font-weight:bold;">' + error.message + '</p>';
            }
        });
    }

    if (submissionForm) {
        submissionForm.addEventListener("submit", async function (event) {

            event.preventDefault();

            const formData = new FormData(submissionForm);
            const data = {};

            formData.forEach(function (value, key) {
                if (!(value instanceof File)) {
                    data[key] = value;
                }
            });

            try {

                const imageInput = submissionForm.querySelector('input[name="graphicUpload"]');
                const selectedImage = imageInput && imageInput.files
                    ? imageInput.files[0]
                    : null;

                data.graphicUpload = await prepareSubmissionImage(
                    selectedImage,
                    ["event", "coupon", "hiring"].includes(data.submissionType)
                );

                if (data.graphicUpload) {
                    data.resizeBuildMarker = data.graphicUpload.buildMarker;
                    data.resizeSourceDimensions = data.graphicUpload.sourceDimensions;
                    data.resizeOutputDimensions = data.graphicUpload.outputDimensions;
                }

                const response = await fetch(
                    "/.netlify/functions/submit-listing",
                    {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify(data)
                    }
                );

                const result = await response.json();

                if (response.ok && result.success) {
                    alert("Submission sent successfully for review.");
                    submissionForm.reset();
                    updateCategoryOptions();
                    toggleDealFields();
                    updatePackageOptions();
                    toggleEventAddressField();
                } else {
                    alert(result.error || "Submission failed.");
                }

            } catch (error) {

                console.error(error);
                alert(error.message || "There was a problem submitting the form.");
            }
        });
    }
    updateCategoryOptions();
    toggleDealFields();
    updatePackageOptions();
    toggleEventAddressField();
    updatePricingSummary();
});
