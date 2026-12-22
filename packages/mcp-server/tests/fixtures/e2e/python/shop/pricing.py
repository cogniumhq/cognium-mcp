def total(prices):
    return sum(p for p in prices if p > 0)


def unreached_discount(price):
    return price * 0.9
