interface GuideLink {
  href: string;
  label: string;
}

interface Guide {
  slug: string;
  title: string;
  description: string;
  intro: string;
  stepsHeading: string;
  steps: { title: string; body: string }[];
  sections: { title: string; body: string; source?: GuideLink }[];
  faq: { question: string; answer: string }[];
  tool: GuideLink;
  relatedTools?: readonly GuideLink[];
  unfollowerLink?: { intro: string; label: string };
}

const followingViewerPath = "/following-viewer#following-viewer-tool";
const followerViewerPath = "/follower-viewer#instagram-handle";

const followerTrackerLink: GuideLink = {
  href: "/follower-tracker",
  label: "Track changes in follower counts",
};

export const defaultRelatedTools: readonly GuideLink[] = [
  followerTrackerLink,
  { href: "/follower-viewer", label: "Browse public follower records" },
];

export const publicFollowersGuideSlug = "how-to-see-someones-followers-on-instagram";

const instagramPrivacy: GuideLink = {
  href: "https://help.instagram.com/517073653436611/",
  label: "Instagram Help Center on public and private accounts",
};

export const blogGuides: readonly Guide[] = [
  {
    slug: "how-to-see-who-someone-recently-followed-on-instagram",
    title: "How to See Who Someone Recently Followed on Instagram",
    description: "Compare two dated snapshots of a public Instagram following list to see which accounts appeared between checks and what the comparison can tell you.",
    intro: "To see who someone recently followed on Instagram, save their visible following list on two separate dates and compare the usernames. An account that appears only in the second list is newly visible between those checks. A single view of someone else’s Following tab cannot reliably tell you which account they followed most recently.",
    stepsHeading: "How to compare two following lists step by step",
    steps: [
      {
        title: "Check the same public profile",
        body: "Enter the username or Instagram profile URL in the Following Viewer. Select View Following, then confirm the profile and choose View Following List. Confirm the handle before saving your first record.",
      },
      {
        title: "Save a dated baseline",
        body: "Save the visible usernames together with the date, the number of rows shown, and the profile’s following count. If your plan gives you a Download CSV button, you can save the available rows in a spreadsheet.",
      },
      {
        title: "Repeat the check on a later day",
        body: "Use the same profile and aim for comparable coverage. Record the new row count and date. A larger second list can reveal extra rows simply because more were available to view.",
      },
      {
        title: "Compare usernames across both records",
        body: "Normalize capitalization and remove any leading @ symbols in your spreadsheet. Find the handles that occur only in the later record and review a few profiles to spot possible renames. Treat the result as candidates for new follows during the interval.",
      },
    ],
    sections: [
      {
        title: "Why the top of the list does not tell you who was followed last",
        body: "The public following data available in the viewer contains profile information, such as usernames and profile links. It carries no follow timestamps. A change in row position therefore gives you no timestamp to compare. Save each list with a date so you can describe the interval you actually observed.",
      },
      {
        title: "Example with a public creator account",
        body: "Suppose you check a public photography account on Monday and Thursday. The Monday record includes @northlight and @framesdaily. The Thursday record includes both plus @photojournal. With comparable coverage, @photojournal is a candidate for a follow between the checks. If Monday had 40 visible rows and Thursday had 100, check whether @photojournal was simply outside the earlier sample.",
      },
    ],
    faq: [
      {
        question: "Can I find the exact date someone followed an account?",
        answer: "The available public following rows have no follow timestamp. A dated comparison can narrow the window to the time between two checks.",
      },
      {
        question: "Can I compare an account I have never checked before?",
        answer: "You can save the first list as a baseline today. You need an earlier record of that profile’s following list to identify changes from an earlier date.",
      },
      {
        question: "Do I need a CSV to compare the lists?",
        answer: "You can record visible usernames manually. CSV is useful for longer lists when your plan supports downloading the rows available to you.",
      },
      {
        question: "Can a renamed account appear as a new follow?",
        answer: "Yes. Comparing text alone can treat a changed username as a new row. Check the linked profile before counting an unfamiliar handle as a new follow.",
      },
      {
        question: "Can I use this workflow for a private Instagram account?",
        answer: "The Following Viewer requires a public target account. Use a profile whose following data Instagram makes available.",
      },
    ],
    tool: { href: followingViewerPath, label: "Compare public Instagram following lists" },
    unfollowerLink: { intro: "To compare who stopped following a profile, use the", label: "Instagram unfollowers tracker" },
  },
  {
    slug: "instagram-following-list-order",
    title: "Instagram Following List Order",
    description: "Learn what the order of an Instagram following list can tell you, when your own list may offer date sorting, and how to read someone else’s list.",
    intro: "Instagram following list order depends on whose list you open and which controls Instagram offers in that view. Your own Following tab may offer a date-based sort. On someone else’s profile, treat the displayed order as a browsing order. A handle near the top is no proof of a recent follow.",
    stepsHeading: "How to check Instagram following list order step by step",
    steps: [
      {
        title: "Identify which account owns the list",
        body: "On a profile, Following contains the accounts that profile follows. Followers contains the accounts that follow it. Check the label before interpreting what any row represents.",
      },
      {
        title: "Look for sorting on your own profile",
        body: "Open Following on your own Instagram profile. If there is a Sort by control with options for the date followed, choose Latest or Earliest for that view. Instagram’s controls can vary by interface.",
      },
      {
        title: "Use visible entries when checking someone else’s list",
        body: "Open the public profile’s Following tab and find the specific handle you want to check. When the list is available, its entries can answer whether a handle appears in the accessible list.",
      },
      {
        title: "Choose a separate method for changes over time",
        body: "Save the visible rows on two different dates and compare the accounts present in each record. Keep track of how much of the profile’s list you could see each time.",
      },
    ],
    sections: [
      {
        title: "What a row position can tell you",
        body: "Position tells you where an account appears in the list you are looking at. The public rows in our browser viewer carry no follow timestamps, and the viewer has no chronological sort. For recency, work with dated observations. For a particular profile, match its username or profile URL.",
      },
      {
        title: "Example with a public studio profile",
        body: "Imagine a public design studio following @paperbench, @softgrid and @typeworks. If @typeworks is first in one view and third in the next, both views still show the same set of handles. Record a change when a handle appears in one dated list and is absent from the other, then check that both lists have comparable coverage.",
      },
      {
        title: "What privacy settings can change",
        body: "Instagram applies different visibility rules to public and private accounts and to the accounts they follow. The Following Viewer works with publicly available following data. If the profile’s count is higher than the rows displayed, treat the list as a partial view.",
        source: instagramPrivacy,
      },
    ],
    faq: [
      {
        question: "Does the first account in someone’s following list mean they followed it last?",
        answer: "Position alone does not establish a follow date. To investigate recent changes, compare two dated records of the visible list.",
      },
      {
        question: "Can I sort my own following list from newest to oldest?",
        answer: "If your Instagram Following tab offers Sort by Date followed, use the Latest option. The controls available can vary by interface.",
      },
      {
        question: "Does the Following Viewer sort a public list by date?",
        answer: "The viewer shows rows available from the public list. The data contains no follow dates to use for date sorting.",
      },
      {
        question: "Can I tell which accounts someone interacts with most from this order?",
        answer: "A following list shows account relationships. Use direct evidence for interaction history instead of drawing conclusions from row position.",
      },
      {
        question: "Why does the following count differ from the number of rows I can see?",
        answer: "The profile count and the available list are separate. Instagram visibility and your viewing allowance can limit the rows displayed.",
      },
    ],
    tool: { href: followingViewerPath, label: "Browse the available Instagram following list" },
    unfollowerLink: { intro: "To identify follower changes over time,", label: "compare two follower snapshots" },
  },
  {
    slug: "how-to-see-who-someone-follows-on-instagram",
    title: "How to See Who Someone Follows on Instagram",
    description: "Open a public Instagram account’s Following list in a browser, check the visible accounts, and interpret how many rows are available.",
    intro: "To see who someone follows on Instagram, open their profile and choose Following. On a public account, you can browse the list when Instagram makes it available. For a browser view of the available rows, enter the public handle in the Following Viewer and confirm the profile before opening its list.",
    stepsHeading: "How to view a public Instagram following list step by step",
    steps: [
      {
        title: "Find the correct public profile",
        body: "Use the account’s exact Instagram username or its profile URL. Similar display names can refer to different accounts, so confirm the handle before checking the list.",
      },
      {
        title: "Select View Following to check the profile",
        body: "Enter the username or URL in the Following Viewer and select View Following. Review the returned profile and its following count.",
      },
      {
        title: "Open the available following rows",
        body: "Select View Following List. The results show the available accounts, such as their usernames, names and verification status where provided. Use Load more if the tool offers additional rows.",
      },
      {
        title: "Check how much of the list you can see",
        body: "Compare the Showing count with the profile’s total. If the Download CSV button is available on your plan, you can save the rows you have unlocked for later reference.",
      },
    ],
    sections: [
      {
        title: "Following and Followers answer different questions",
        body: "Following shows whom the selected profile follows. Followers shows who follows the selected profile. If you are researching a brand’s partnerships, look under Following. If you want to examine its audience, look under Followers.",
      },
      {
        title: "Example with a public brand account",
        body: "Suppose a public coffee shop’s profile says it follows 300 accounts. You can use the visible list to look for a supplier whose exact handle you know. If you see only 80 rows, record a missing supplier as unconfirmed. A missing result in a partial view does not establish whether the shop follows that account.",
      },
      {
        title: "Why some following lists are unavailable",
        body: "Privacy and visibility affect what can be retrieved. A public profile can still have fewer accessible following rows than its profile count. When the viewer cannot read a list, use only the information Instagram makes available to you.",
        source: instagramPrivacy,
      },
    ],
    faq: [
      {
        question: "Do I need an Instagram password to use the Following Viewer?",
        answer: "The browser-based Following Viewer uses a public Instagram username or profile URL. It does not ask you for your Instagram password.",
      },
      {
        question: "Can I view someone’s private Instagram following list?",
        answer: "The Following Viewer works with public target profiles and their available following data.",
      },
      {
        question: "Can I search for a specific person in the list?",
        answer: "You can look for their exact handle in the rows displayed. To review additional accounts, load more rows when the tool offers them.",
      },
      {
        question: "Can I export the list to a spreadsheet?",
        answer: "Pro users can download the unlocked following rows as CSV when the button is available for the result.",
      },
      {
        question: "Will a later check show the same usernames?",
        answer: "Following relationships, usernames and public visibility can change. Record the date and the number of rows whenever you need a reference for later.",
      },
    ],
    tool: { href: followingViewerPath, label: "View who a public Instagram account follows" },
    unfollowerLink: { intro: "To check changes in who follows a profile,", label: "find changes in a public follower list" },
  },
  {
    slug: publicFollowersGuideSlug,
    title: "How to See Someone’s Followers on Instagram",
    description: "See who follows a public Instagram account, check an exact username in the available follower rows, and learn why the list can be shorter than the count.",
    intro: "Open the person’s Instagram profile and select Followers to see the list Instagram makes available to you. If you only have a public username or profile link, you can also check the available rows in your browser with the Instagram Follower Viewer.",
    stepsHeading: "How to view someone’s public Instagram followers",
    steps: [
      {
        title: "Check the profile username",
        body: "Open the Follower Viewer and paste the username or profile link. Choose View Followers. Confirm the handle and follower count shown on the profile before asking for the list.",
      },
      {
        title: "Review the estimate and open the list",
        body: "The profile check shows an estimate before the tool fetches follower rows. Review the estimate and your available Export Credits, complete the bot check, then select View Follower List.",
      },
      {
        title: "Look for the exact handle",
        body: "Browse the returned rows page by page. If two profiles have the same display name, match the username or open the profile link to confirm which one you found.",
      },
      {
        title: "Save a dated copy if you need one",
        body: "Use Download CSV when a result is available. Note the date, the profile’s displayed follower count and the number of rows delivered. Those details help you interpret a partial list later.",
      },
    ],
    sections: [
      {
        title: "What a missing username means",
        body: "Suppose a public bakery shows 1,200 followers, but the viewer returns 200 rows. Finding a customer’s exact handle confirms it appears in those rows. If the handle is absent, you still do not know whether the customer follows the bakery. Instagram visibility, Export Credits and per-job limits can all reduce the number of rows you see.",
      },
      {
        title: "Followers, Following and follower-count history",
        body: "Followers shows who follows the profile. Following shows the accounts that profile follows. If your question is whether a creator’s audience is growing, a series of follower counts over time is more useful than looking at one list.",
      },
      {
        title: "Public and private profile limits",
        body: "The browser viewer uses available follower data for public profiles. For a private profile, use Instagram’s own access rules. A public profile can also have follower rows that the viewer cannot retrieve.",
        source: instagramPrivacy,
      },
    ],
    faq: [
      {
        question: "Can I see someone’s Instagram followers without logging in to Instagram?",
        answer: "The Follower Viewer uses a public username or profile link and runs in your browser. It does not ask for an Instagram account or password.",
      },
      {
        question: "Can I see a private account’s followers?",
        answer: "The viewer supports public profiles only. Instagram controls who can access a private profile.",
      },
      {
        question: "Why does the list have fewer rows than the follower count?",
        answer: "The profile count is separate from the available list. Instagram visibility, your Export Credits balance and the limits of one job affect how many rows a result contains.",
      },
      {
        question: "Do I use more Export Credits when I change pages or download the CSV?",
        answer: "Paging through a saved result and downloading the CSV for that same result do not use additional Export Credits.",
      },
      {
        question: "Does the list show when someone started following?",
        answer: "The public rows show available account information at the time of the check. They do not contain the date an account started following.",
      },
    ],
    tool: { href: followerViewerPath, label: "See who follows a public Instagram account" },
    relatedTools: [
      { href: "/following-viewer", label: "View the accounts a public profile follows" },
      followerTrackerLink,
    ],
  },
];

export function guidePath(slug: string) {
  return `/blog/${slug}`;
}
